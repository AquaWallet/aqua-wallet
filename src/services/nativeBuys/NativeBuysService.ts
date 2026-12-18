import { appService } from '../appService';
import { accountService } from '../account';
import { AnkaraHttpClient } from '../ankara/AnkaraHttpClient';
import type {
  NativeBuysGetQuotesResponse,
  RampOrderRequest,
  RampOrder,
  RampOrderListItem,
  RampOrdersParams,
} from './types';
import { dropNonHttpsCheckoutUrl } from './types';
import { hasRampOrderIdentity, rampOrdersMatch } from './orderIdentity';

const LOG_TAG = 'NativeBuysService';

function toListItem(order: RampOrder): RampOrderListItem {
  return { ...order, createdAt: new Date().toISOString() };
}

class NativeBuysServiceClass extends AnkaraHttpClient {
  private localOrders: RampOrderListItem[] = [];

  constructor() {
    super(LOG_TAG, { convertToCamel: true });
  }

  private withAuth<T>(fn: (token: string) => Promise<T>): Promise<T> {
    const walletId = appService.getCurrentWallet()?.id;
    if (!walletId) throw new Error('No active wallet');
    return accountService.withAuth(walletId, fn);
  }

  registerCreatedOrder(order: RampOrder): void {
    // Without an id we cannot reconcile against the list endpoint later — skip the stub.
    if (!hasRampOrderIdentity(order)) {
      return;
    }
    const listItem = toListItem(order);
    this.localOrders = [listItem, ...this.localOrders.filter(o => !rampOrdersMatch(o, listItem))];
  }

  private mergeOrders(remote: RampOrderListItem[]): RampOrderListItem[] {
    // Start from server rows (source of truth). Append local stubs that are not yet on the list.
    const merged: RampOrderListItem[] = [...remote];
    for (const local of this.localOrders) {
      if (!hasRampOrderIdentity(local)) continue;
      if (!merged.some(r => rampOrdersMatch(local, r))) {
        merged.push(local);
      }
    }

    // Drop stubs the server has already returned (and any id-less leftovers).
    this.localOrders = this.localOrders.filter(
      local => hasRampOrderIdentity(local) && !remote.some(r => rampOrdersMatch(local, r)),
    );

    return merged.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  async getQuotes(
    fiatCurrency: string,
    fiatAmount: number,
    region: string,
  ): Promise<NativeBuysGetQuotesResponse> {
    const params = new URLSearchParams({
      amount: String(fiatAmount),
      currency: fiatCurrency,
      region,
    });
    return this.request<NativeBuysGetQuotesResponse>(
      'GET',
      `/api/v1/ramps/quotes?${params.toString()}`,
    );
  }

  async getOrders(params?: RampOrdersParams): Promise<RampOrderListItem[]> {
    const p = new URLSearchParams();
    if (params?.dateFrom) p.set('date_from', params.dateFrom);
    if (params?.dateTo) p.set('date_to', params.dateTo);
    if (params?.provider) p.set('provider', params.provider);
    if (params?.status) p.set('status', params.status);
    const qs = p.toString();
    const remote = await this.withAuth(token =>
      this.request<RampOrderListItem[]>('GET', `/api/v1/ramps/orders/${qs ? `?${qs}` : ''}`, {
        token,
      }),
    );
    return this.mergeOrders(remote.map(dropNonHttpsCheckoutUrl));
  }

  /** Re-fetch a single order from the provider-scoped list endpoint. */
  async refreshOrder(
    order: Pick<RampOrderListItem, 'orderId' | 'orderIdOnProvider' | 'providerId'>,
  ): Promise<RampOrderListItem | null> {
    if (!hasRampOrderIdentity(order)) {
      return null;
    }
    const remote = await this.withAuth(token =>
      this.request<RampOrderListItem[]>(
        'GET',
        `/api/v1/ramps/orders/?provider=${encodeURIComponent(order.providerId)}`,
        { token },
      ),
    );
    const match = remote.find(o => rampOrdersMatch(o, order));
    const updated = match ? dropNonHttpsCheckoutUrl(match) : null;
    if (updated) {
      this.localOrders = [updated, ...this.localOrders.filter(o => !rampOrdersMatch(o, updated))];
    }
    return updated;
  }

  async createOrder(req: RampOrderRequest): Promise<RampOrder> {
    const response = await this.withAuth(token =>
      this.request<RampOrder>('POST', '/api/v1/ramps/orders/', {
        token,
        body: {
          provider: req.provider,
          region: req.region,
          currency: req.currency,
          amount: req.amount,
          payment_method: req.paymentMethod,
          address: req.address,
        },
      }),
    );
    const order = dropNonHttpsCheckoutUrl(response);
    this.registerCreatedOrder(order);
    return order;
  }
}

export const nativeBuysService = new NativeBuysServiceClass();
