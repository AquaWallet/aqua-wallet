import { AppState } from 'react-native';
import { EventEmitter } from 'events';
import { randomBytes } from 'react-native-quick-crypto';
import { logger } from '../../utils/logger';
import { t } from '../../i18n';
import type { AquaPluginContext } from '../PluginContext';
import {
  getSms4SatsApi,
  normalizeSms4SatsError,
  normalizeSms4SatsQuoteError,
  isRetryableSms4SatsQuoteError,
  Sms4SatsHttpError,
  type Sms4SatsApi,
} from './api';
import { Sms4SatsStorage } from './storage';
import { Sms4SatsFlowState, SMS4SATS_TERMINAL_STATUSES } from './types';
import type {
  Sms4SatsActiveOrder,
  Sms4SatsCheckoutIntent,
  Sms4SatsCountry,
  Sms4SatsService,
  Sms4SatsState,
} from './types';

const LOG_TAG = 'Sms4SatsInternalService';
const KNOWN_STATUSES = new Set([
  'pending_payment',
  'paid',
  'allocating',
  'waiting_for_sms',
  'code_received',
  'settlement_pending',
  'release_pending',
  'expiring',
  'cancelling',
  ...SMS4SATS_TERMINAL_STATUSES,
]);

export function canCancelSms4SatsOrder(order: Sms4SatsActiveOrder): boolean {
  return (
    !order.archived &&
    order.snapshot.cancellation.eligible &&
    (!order.paymentStarted || !!order.snapshot.paidAt)
  );
}

function initialState(): Sms4SatsState {
  return {
    flowState: Sms4SatsFlowState.SELECTION,
    countries: [],
    isLoadingCountries: false,
    selectedCountry: null,
    services: [],
    isLoadingServices: false,
    selectedService: null,
    quotedPriceSats: null,
    isLoadingPrice: false,
    priceLoadFailed: false,
    priceError: null,
    activeOrder: null,
    orders: [],
    isCreatingOrder: false,
    hasPendingCheckout: false,
    isDispatchingPayment: false,
    waitingData: {},
    failureMessage: '',
    paymentError: '',
    storageRecoveryRequired: false,
    unreadableOrderIds: [],
    isCancellingOrder: false,
    nowMs: Date.now(),
  };
}
export function isSms4SatsTerminal(order: Sms4SatsActiveOrder): boolean {
  return SMS4SATS_TERMINAL_STATUSES.includes(order.snapshot.status);
}
export function sms4SatsFlow(order: Sms4SatsActiveOrder): Sms4SatsFlowState {
  if (order.archived) return Sms4SatsFlowState.WAITING;
  if (order.snapshot.status === 'completed') return Sms4SatsFlowState.COMPLETED;
  if (isSms4SatsTerminal(order)) return Sms4SatsFlowState.FAILURE;
  return order.snapshot.status === 'pending_payment' && !order.paymentStarted
    ? Sms4SatsFlowState.INVOICE
    : Sms4SatsFlowState.WAITING;
}
function uuid(): string {
  const bytes = randomBytes(16);
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(
    16,
    20,
  )}-${hex.slice(20)}`;
}

export class Sms4SatsInternalService extends EventEmitter {
  private context: AquaPluginContext | null = null;
  private storage: Sms4SatsStorage | null = null;
  private state = initialState();
  private walletId: string | null = null;
  private hydrated = false;
  private epoch = 0;
  private selectionRequest = 0;
  private priceRequest = 0;
  private priceController: AbortController | null = null;
  private priceRetryAt = 0;
  private intent: Sms4SatsCheckoutIntent | null = null;
  private intentUnreadable = false;
  private creations = new Set<Promise<void>>();
  private unsubscribers: (() => void)[] = [];
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private clock: ReturnType<typeof setInterval> | null = null;
  private polling = false;
  private pollDelay = 5000;
  private foreground = true;
  private commits: Promise<void> = Promise.resolve();

  constructor(private readonly api: Sms4SatsApi = getSms4SatsApi()) {
    super();
  }

  initialize(context: AquaPluginContext): void {
    if (this.context) return;
    this.context = context;
    this.storage = new Sms4SatsStorage(context.database, context.secureStorage);
    const subscription = AppState.addEventListener('change', state => {
      this.foreground = state === 'active';
      if (this.foreground) {
        if (!this.hydrated) void this.syncWallet(context.wallet.getCurrent()?.id ?? null);
        else this.startPolling();
      } else {
        this.cancelPriceQuote();
        this.stopPolling();
      }
    });
    this.unsubscribers.push(
      () => subscription.remove(),
      context.wallet.subscribe(wallet => {
        const walletId = wallet?.id ?? null;
        if (walletId !== this.walletId) void this.syncWallet(walletId);
      }),
    );
    // The app's wallet subscription emits changes only; it does not seed new listeners.
    const walletId = context.wallet.getCurrent()?.id ?? null;
    if (walletId !== this.walletId) void this.syncWallet(walletId);
  }

  shutdown(): void {
    this.cancelPriceQuote();
    ++this.epoch;
    this.stopPolling();
    this.unsubscribers.forEach(unsubscribe => unsubscribe());
    this.unsubscribers = [];
    this.context = null;
    this.storage = null;
    this.walletId = null;
    this.hydrated = false;
    this.state = initialState();
    this.removeAllListeners();
  }
  getContext(): AquaPluginContext {
    if (!this.context) throw new Error('SMS4Sats not initialized');
    return this.context;
  }
  getState(): Sms4SatsState {
    return {
      ...this.state,
      orders: [...this.state.orders],
      services: [...this.state.services],
      waitingData: { ...this.state.waitingData },
    };
  }
  private valid(epoch: number): boolean {
    return epoch === this.epoch && this.walletId === this.context?.wallet.getCurrent()?.id;
  }
  private emitState(): void {
    this.emit('stateChanged', this.getState());
  }
  private error(error: unknown, selection = false): void {
    logger.warn(
      LOG_TAG,
      'Operation failed',
      error instanceof Sms4SatsHttpError ? { status: error.status } : { kind: 'local' },
    );
    const message = selection ? normalizeSms4SatsQuoteError(error) : normalizeSms4SatsError(error);
    this.state = { ...this.state, failureMessage: message };
    this.emitState();
    if (this.listenerCount('error')) this.emit('error', message);
  }

  async syncWallet(walletId: string | null): Promise<void> {
    if (this.walletId === walletId && this.hydrated) return;
    this.cancelPriceQuote();
    const epoch = ++this.epoch;
    this.stopPolling();
    this.walletId = walletId;
    this.hydrated = false;
    this.intent = null;
    this.intentUnreadable = false;
    this.state = initialState();
    this.emitState();
    if (!walletId || !this.storage) return;
    try {
      const [orders, intent] = await Promise.all([
        this.storage.load(walletId),
        this.storage.loadIntent(walletId).catch(() => {
          if (this.valid(epoch)) this.intentUnreadable = true;
          logger.warn(LOG_TAG, 'Checkout intent unreadable');
          return null;
        }),
      ]);
      if (!this.valid(epoch)) return;
      this.intent = intent;
      this.state = {
        ...this.state,
        orders,
        unreadableOrderIds: [...this.storage.unreadableOrderIds],
        selectedCountry: intent?.country ?? null,
        selectedService: intent?.service ?? null,
        hasPendingCheckout: Boolean(intent) || this.intentUnreadable,
        storageRecoveryRequired:
          this.intentUnreadable || this.storage.unreadableOrderIds.length > 0,
      };
      this.hydrated = true;
      const active = orders.find(order => !order.archived && !isSms4SatsTerminal(order));
      if (active) this.showOrder(active);
      this.startPolling();
      this.emitState();
      await this.loadCountries(epoch);
    } catch (error) {
      if (this.valid(epoch)) this.error(error);
    }
  }

  private showOrder(order: Sms4SatsActiveOrder): void {
    const message = [...order.snapshot.messages]
      .filter(message => message.code)
      .sort(
        (a, b) => (Date.parse(b.receivedAt ?? '') || 0) - (Date.parse(a.receivedAt ?? '') || 0),
      )[0]?.code;
    this.state = {
      ...this.state,
      activeOrder: order,
      flowState: sms4SatsFlow(order),

      waitingData: {
        code: message,
      },
      failureMessage:
        isSms4SatsTerminal(order) && order.snapshot.status !== 'completed'
          ? t('sms4satsHoldReleased')
          : '',
      nowMs: Date.now(),
    };
    this.emitState();
  }

  async openOrder(orderId: string): Promise<void> {
    const order = this.state.orders.find(order => order.orderId === orderId);
    if (order) this.showOrder(order);
  }

  private async commitOrder(
    order: Sms4SatsActiveOrder,
    epoch: number,
    localOnly = false,
    requestedSnapshot?: Sms4SatsActiveOrder['snapshot'],
  ): Promise<void> {
    const task = this.commits.then(async () => {
      if (!this.valid(epoch) || !this.storage) return;
      if (
        order.snapshot.orderId !== order.orderId ||
        order.snapshot.priceSats !== order.priceSats ||
        order.snapshot.service !== order.service.code ||
        order.walletId !== this.walletId
      )
        throw new Sms4SatsHttpError(502, 'INVALID_RESPONSE');
      const current = this.state.orders.find(item => item.orderId === order.orderId);
      if (!current) return;
      const paymentStarted = localOnly
        ? order.paymentStarted
        : current?.paymentStarted ?? order.paymentStarted;
      if (
        localOnly &&
        order.paymentStarted &&
        !current?.paymentStarted &&
        current?.snapshot.status !== 'pending_payment'
      )
        return;
      if (localOnly && current)
        order = {
          ...current,
          paymentStarted,
          paymentRetrySwapId: order.paymentRetrySwapId ?? current.paymentRetrySwapId,
          paymentNeedsNewInvoice: order.paymentNeedsNewInvoice ?? current.paymentNeedsNewInvoice,
          archived: order.archived ?? current.archived,
          recoveryRequired: order.recoveryRequired ?? current.recoveryRequired,
        };
      if (
        current &&
        ((!localOnly &&
          requestedSnapshot &&
          JSON.stringify(current.snapshot) !== JSON.stringify(requestedSnapshot) &&
          !(
            current.snapshot.updatedAt &&
            order.snapshot.updatedAt &&
            Date.parse(order.snapshot.updatedAt) > Date.parse(current.snapshot.updatedAt)
          )) ||
          (isSms4SatsTerminal(current) && !isSms4SatsTerminal(order)) ||
          (current.snapshot.status !== 'pending_payment' &&
            order.snapshot.status === 'pending_payment') ||
          (current.snapshot.updatedAt &&
            order.snapshot.updatedAt &&
            Date.parse(current.snapshot.updatedAt) > Date.parse(order.snapshot.updatedAt)))
      )
        order = current;
      // Local dispatch state must survive even when a poll has superseded the API snapshot.
      order = {
        ...order,
        paymentStarted,
        paymentRetrySwapId: localOnly ? order.paymentRetrySwapId : current.paymentRetrySwapId,
        paymentNeedsNewInvoice: localOnly
          ? order.paymentNeedsNewInvoice
          : current.paymentNeedsNewInvoice,
        archived: order.archived || current?.archived,
      };
      if (current) {
        const messages = new Map(order.snapshot.messages.map(message => [message.id, message]));
        current.snapshot.messages.forEach(message => {
          if (!messages.has(message.id)) messages.set(message.id, message);
        });
        order = {
          ...order,
          snapshot: {
            ...order.snapshot,
            messages: [...messages.values()],
            phoneNumber: order.snapshot.phoneNumber ?? current.snapshot.phoneNumber,
          },
        };
      }
      if (!current || JSON.stringify(current) !== JSON.stringify(order))
        await this.storage.save(order);
      if (!this.valid(epoch)) return;
      this.publishOrder(order);
    });
    this.commits = task.catch(() => {});
    return task;
  }

  private publishOrder(order: Sms4SatsActiveOrder, open = false): void {
    this.state = {
      ...this.state,
      orders: [order, ...this.state.orders.filter(item => item.orderId !== order.orderId)].sort(
        (a, b) => b.createdAt - a.createdAt,
      ),
    };
    if (open || this.state.activeOrder?.orderId === order.orderId) this.showOrder(order);
    else this.emitState();
  }

  async selectCountry(country: Sms4SatsCountry): Promise<void> {
    if (this.intent || this.state.isCreatingOrder || this.state.isDispatchingPayment) return;
    this.cancelPriceQuote();
    this.priceRetryAt = 0;
    this.state = {
      ...this.state,
      selectedCountry: country,
      selectedService: null,
      quotedPriceSats: null,
      isLoadingPrice: false,
      priceLoadFailed: false,
      priceError: null,
    };
    this.emitState();
    await this.loadServices(this.epoch);
  }
  async selectService(service: Sms4SatsService): Promise<void> {
    if (this.intent || this.state.isCreatingOrder || this.state.isDispatchingPayment) return;
    this.state = { ...this.state, selectedService: service, quotedPriceSats: null };
    this.emitState();
    await this.loadPrice(this.epoch);
  }

  async createOrder(): Promise<void> {
    const task = this.createOrderInternal();
    this.creations.add(task);
    try {
      await task;
    } finally {
      this.creations.delete(task);
    }
  }

  private async createOrderInternal(): Promise<void> {
    if (!this.walletId || !this.storage || !this.hydrated) return;
    const unresolved = this.state.orders.find(
      order => !order.archived && !isSms4SatsTerminal(order),
    );
    if (unresolved) {
      this.showOrder(unresolved);
      return;
    }
    const { selectedCountry: country, selectedService: service } = this.state;
    if (
      !country ||
      !service ||
      this.state.storageRecoveryRequired ||
      this.state.isCreatingOrder ||
      this.state.isDispatchingPayment ||
      this.state.isCancellingOrder
    )
      return;
    const epoch = this.epoch;
    const walletId = this.walletId;
    const repository = this.storage;
    if (
      this.intent &&
      (this.intent.country.id !== country.id || this.intent.service.code !== service.code)
    ) {
      this.error(new Sms4SatsHttpError(409, 'CHECKOUT_PENDING'));
      return;
    }
    this.state = {
      ...this.state,
      activeOrder: null,
      isCreatingOrder: true,
      failureMessage: '',
      paymentError: '',
    };
    this.emitState();
    let creationAccepted = false;
    try {
      const intent = this.intent ?? { idempotencyKey: uuid(), country, service };
      await repository.saveIntent(walletId, intent);
      if (!this.valid(epoch)) return;
      this.intent = intent;
      this.state = { ...this.state, hasPendingCheckout: true };
      const result = await this.api.createOrder(
        { country: intent.country.id, service: intent.service.code },
        intent.idempotencyKey,
      );
      creationAccepted = true;
      // A replay may return the original creation response or the current status.
      const snapshot = await this.api.getOrder(result.orderId, result.accessToken);
      const order: Sms4SatsActiveOrder = {
        orderId: result.orderId,
        walletId,
        invoice: result.invoice,
        accessToken: result.accessToken,
        country: intent.country,
        service: intent.service,
        priceSats: result.priceSats,
        createdAt: Date.parse(snapshot.createdAt),
        paymentStarted: false,
        snapshot,
      };
      // Persist even when the user switched wallets while the creation request was in flight.
      await repository.save(order);
      await repository.clearIntent(walletId);
      if (!this.valid(epoch)) return;
      this.intent = null;
      this.state = { ...this.state, hasPendingCheckout: false };
      this.publishOrder(order, true);
      this.startPolling();
    } catch (error) {
      // These responses definitively reject creation. Ambiguous failures retain the original key.
      if (
        !creationAccepted &&
        error instanceof Sms4SatsHttpError &&
        (([400, 401, 403, 404, 422].includes(error.status) && error.code !== 'INVALID_RESPONSE') ||
          error.code === 'UNAVAILABLE')
      ) {
        try {
          await repository.clearIntent(walletId);
          if (this.valid(epoch)) {
            this.intent = null;
            this.state = { ...this.state, hasPendingCheckout: false };
          }
        } catch {
          logger.warn(LOG_TAG, 'Could not clear checkout intent');
        }
      }
      if (this.valid(epoch)) {
        this.state = {
          ...this.state,
          flowState: Sms4SatsFlowState.FAILURE,
          services:
            error instanceof Sms4SatsHttpError && error.code === 'UNAVAILABLE'
              ? this.state.services.filter(item => item.code !== service.code)
              : this.state.services,
        };
        this.error(error);
      }
    } finally {
      if (this.valid(epoch)) {
        this.state = { ...this.state, isCreatingOrder: false };
        this.emitState();
      }
    }
  }

  async payOrder(confirmedTotal: number, confirmedOrderId: string): Promise<void> {
    const order = this.state.activeOrder;
    if (
      !order ||
      order.orderId !== confirmedOrderId ||
      !this.context ||
      !this.hydrated ||
      this.state.isDispatchingPayment ||
      this.state.isCancellingOrder ||
      order.archived ||
      order.paymentStarted ||
      order.paymentNeedsNewInvoice ||
      order.snapshot.status !== 'pending_payment'
    )
      return;
    const epoch = this.epoch;
    const context = this.context;
    this.state = {
      ...this.state,
      isDispatchingPayment: true,
      failureMessage: '',
      paymentError: '',
    };
    this.emitState();
    try {
      const snapshot = await this.api.getOrder(order.orderId, order.accessToken);
      if (!this.valid(epoch)) return;
      if (snapshot.priceSats !== order.priceSats || snapshot.service !== order.service.code)
        throw new Sms4SatsHttpError(400, 'ORDER_DETAILS_CHANGED');
      await this.commitOrder({ ...order, snapshot }, epoch, false, order.snapshot);
      if (this.state.activeOrder?.snapshot.status !== 'pending_payment') return;
      const decoded = context.payments.decodeLightningInvoice(order.invoice);
      if (
        !decoded ||
        decoded.amount !== order.priceSats ||
        !decoded.expiresAt ||
        decoded.expiresAt * 1000 <= Date.now()
      )
        throw new Sms4SatsHttpError(400, 'INVALID_INVOICE');
      const quote = await context.payments.getSwapQuote(order.invoice, order.paymentRetrySwapId);
      if (!this.valid(epoch)) return;
      if (decoded.expiresAt * 1000 <= Date.now())
        throw new Sms4SatsHttpError(400, 'INVALID_INVOICE');
      const balance = context.balances.getLbtcBalance();
      if (
        !Number.isSafeInteger(quote.totalCost) ||
        quote.totalCost < order.priceSats ||
        !Number.isFinite(balance) ||
        balance < quote.totalCost
      )
        throw new Sms4SatsHttpError(400, 'INSUFFICIENT_FUNDS');
      if (!Number.isSafeInteger(confirmedTotal) || quote.totalCost > confirmedTotal)
        throw new Sms4SatsHttpError(409, 'PRICE_CHANGED');
      const current = this.state.orders.find(item => item.orderId === order.orderId);
      if (!current || current.snapshot.status !== 'pending_payment') return;
      await this.commitOrder({ ...current, paymentStarted: true }, epoch, true);
      if (!this.valid(epoch)) return;
      const persisted = this.state.orders.find(item => item.orderId === order.orderId);
      if (!persisted?.paymentStarted || persisted.snapshot.status !== 'pending_payment') return;
      // A persisted marker makes a crash or ambiguous native return non-retryable.
      const result = await context.payments.payLightningInvoice(
        order.invoice,
        order.priceSats,
        confirmedTotal,
        persisted.paymentRetrySwapId,
      );
      if (!this.valid(epoch)) return;
      if (result.status !== 'success') {
        if (result.dispatched === false) {
          await this.commitOrder(
            {
              ...persisted,
              paymentStarted: false,
              paymentRetrySwapId: result.retrySwapId ?? persisted.paymentRetrySwapId,
              paymentNeedsNewInvoice: result.failureReason === 'newInvoiceRequired',
            },
            epoch,
            true,
          );
          throw new Sms4SatsHttpError(
            result.failureReason === 'priceChanged' ? 409 : 400,
            result.failureReason === 'priceChanged'
              ? 'PRICE_CHANGED'
              : result.failureReason === 'newInvoiceRequired'
              ? 'NEW_INVOICE_REQUIRED'
              : 'PAYMENT_REFUSED',
          );
        }
        throw new Sms4SatsHttpError(503, 'PAYMENT_UNKNOWN');
      }
    } catch (error) {
      if (this.valid(epoch)) {
        this.state = { ...this.state, paymentError: normalizeSms4SatsError(error) };
        this.error(error);
      }
    } finally {
      if (this.valid(epoch)) {
        this.state = { ...this.state, isDispatchingPayment: false };
        this.emitState();
        this.startPolling();
      }
    }
  }

  async cancelOrder(): Promise<void> {
    const order = this.state.activeOrder;
    if (
      !order ||
      !canCancelSms4SatsOrder(order) ||
      this.state.isCancellingOrder ||
      this.state.isDispatchingPayment
    )
      return;
    const epoch = this.epoch;
    this.state = { ...this.state, isCancellingOrder: true };
    this.emitState();
    try {
      const snapshot = await this.api.getOrder(order.orderId, order.accessToken);
      if (!this.valid(epoch)) return;
      await this.commitOrder({ ...order, snapshot }, epoch, false, order.snapshot);
      const current = this.state.orders.find(item => item.orderId === order.orderId);
      if (!current || !canCancelSms4SatsOrder(current))
        throw new Sms4SatsHttpError(409, 'ORDER_NOT_CANCELLABLE');
      const cancelled = await this.api.cancelOrder(order.orderId, order.accessToken);
      await this.commitOrder({ ...current, snapshot: cancelled }, epoch, false, current.snapshot);
    } catch (error) {
      if (this.valid(epoch)) {
        this.error(error);
        await this.refreshOrder(order, epoch).catch(() => {});
      }
    } finally {
      if (this.valid(epoch)) {
        this.state = { ...this.state, isCancellingOrder: false };
        this.emitState();
        this.startPolling();
      }
    }
  }

  async changeSelection(): Promise<void> {
    if (
      this.state.isDispatchingPayment ||
      this.state.isCreatingOrder ||
      this.state.isCancellingOrder
    )
      return;
    const active = this.state.activeOrder;
    if (active && !isSms4SatsTerminal(active)) {
      if (active.snapshot.status !== 'pending_payment' || active.paymentStarted) return;
      await this.cancelOrder();
      if (!this.state.activeOrder || !isSms4SatsTerminal(this.state.activeOrder)) return;
    }
    this.state = {
      ...this.state,
      activeOrder: null,
      flowState: Sms4SatsFlowState.SELECTION,
      waitingData: {},
      failureMessage: '',
      quotedPriceSats: null,
    };
    this.emitState();
    await this.loadPrice(this.epoch);
  }
  async retryStorage(): Promise<void> {
    this.hydrated = false;
    await this.syncWallet(this.walletId);
  }

  async forgetUnreadableOrders(
    walletId: string | null,
    orderIds: readonly string[],
  ): Promise<void> {
    if (
      !walletId ||
      walletId !== this.walletId ||
      !this.storage ||
      !this.hydrated ||
      this.state.isCreatingOrder ||
      this.state.isDispatchingPayment ||
      this.state.isCancellingOrder
    )
      return;
    const epoch = this.epoch;
    this.hydrated = false;
    this.stopPolling();
    try {
      await this.commits;
      if (!this.valid(epoch)) return;
      await this.storage.forgetUnreadableOrders(walletId, orderIds, () => this.valid(epoch));
      if (this.valid(epoch)) await this.syncWallet(walletId);
    } catch (error) {
      if (this.valid(epoch)) this.error(error);
    }
  }

  async discardCheckout(): Promise<void> {
    if (
      !this.storage ||
      !this.walletId ||
      this.state.isCreatingOrder ||
      this.state.isDispatchingPayment
    )
      return;
    try {
      await this.storage.clearIntent(this.walletId);
      this.intent = null;
      this.intentUnreadable = false;
      this.state = {
        ...this.state,
        hasPendingCheckout: false,
        storageRecoveryRequired: this.storage.unreadableOrderIds.length > 0,
      };
      await this.changeSelection();
    } catch (error) {
      this.error(error);
    }
  }

  async archiveOrder(): Promise<void> {
    const order = this.state.activeOrder;
    if (!order?.recoveryRequired || this.state.isDispatchingPayment || this.state.isCancellingOrder)
      return;
    try {
      await this.commitOrder({ ...order, archived: true }, this.epoch, true);
      this.closeOrder();
    } catch (error) {
      this.error(error);
    }
  }

  closeOrder(): void {
    this.state = {
      ...this.state,
      activeOrder: null,
      flowState: Sms4SatsFlowState.SELECTION,
      waitingData: {},
      failureMessage: '',
      paymentError: '',
    };
    this.emitState();
    void this.refreshPriceIfNeeded();
  }

  async prepareWalletDeletion(walletId: string): Promise<void> {
    if (this.walletId === walletId) {
      ++this.epoch;
      this.stopPolling();
      this.cancelPriceQuote();
      this.hydrated = false;
      this.state = initialState();
      this.emitState();
    }
    await Promise.allSettled([...this.creations]);
    await this.commits;
  }

  async deleteOrder(orderId: string): Promise<void> {
    const order = this.state.orders.find(order => order.orderId === orderId);
    if (!order || (!order.archived && !isSms4SatsTerminal(order)) || !this.storage) return;
    const epoch = this.epoch;
    const task = this.commits.then(async () => {
      if (!this.valid(epoch) || !this.storage) return;
      await this.storage.delete(order);
      if (!this.valid(epoch)) return;
      this.state = {
        ...this.state,
        orders: this.state.orders.filter(item => item.orderId !== orderId),
      };
      if (this.state.activeOrder?.orderId === orderId)
        this.state = {
          ...this.state,
          activeOrder: null,
          flowState: Sms4SatsFlowState.SELECTION,
          waitingData: {},
        };
      this.emitState();
    });
    this.commits = task.catch(() => {});
    try {
      await task;
    } catch (error) {
      if (this.valid(epoch)) this.error(error);
    }
  }

  private async loadCountries(epoch: number): Promise<void> {
    this.state = { ...this.state, isLoadingCountries: true };
    this.emitState();
    try {
      const countries = await this.api.getCountries();
      if (!this.valid(epoch)) return;
      this.state = {
        ...this.state,
        countries,
        selectedCountry:
          this.intent?.country ??
          countries.find(c => c.id === this.state.selectedCountry?.id) ??
          countries.find(c => c.id === 'auto') ??
          countries[0] ??
          null,
      };
      await this.loadServices(epoch);
    } catch (error) {
      if (this.valid(epoch)) this.error(error, true);
    } finally {
      if (this.valid(epoch)) {
        this.state = { ...this.state, isLoadingCountries: false };
        this.emitState();
      }
    }
  }
  async refreshSelection(): Promise<void> {
    if (!this.hydrated) {
      await this.syncWallet(this.context?.wallet.getCurrent()?.id ?? null);
      return;
    }
    if (this.state.isLoadingCountries || this.state.isCreatingOrder) return;
    await this.loadCountries(this.epoch);
  }
  async refreshPrice(): Promise<void> {
    if (
      !this.hydrated ||
      this.state.isLoadingPrice ||
      this.state.isCreatingOrder ||
      this.state.isDispatchingPayment ||
      this.intent
    )
      return;
    await this.loadPrice(this.epoch);
  }
  cancelPriceQuote(): void {
    ++this.priceRequest;
    this.priceController?.abort();
    this.priceController = null;
    if (this.state.isLoadingPrice) {
      this.state = { ...this.state, isLoadingPrice: false };
      this.emitState();
    }
  }
  async refreshPriceIfNeeded(): Promise<void> {
    if (
      !this.foreground ||
      this.state.flowState !== Sms4SatsFlowState.SELECTION ||
      this.state.quotedPriceSats !== null ||
      !this.state.selectedCountry ||
      !this.state.selectedService ||
      (this.state.priceLoadFailed && Date.now() < this.priceRetryAt)
    )
      return;
    await this.refreshPrice();
  }
  private async loadServices(epoch: number): Promise<void> {
    const country = this.state.selectedCountry;
    if (!country) return;
    const request = ++this.selectionRequest;
    this.state = { ...this.state, isLoadingServices: true, services: [] };
    this.emitState();
    try {
      const services = await this.api.getCatalog(country.id);
      if (!this.valid(epoch) || request !== this.selectionRequest) return;
      this.state = { ...this.state, services };
      if (this.state.selectedService && !this.state.activeOrder && !this.intent)
        await this.loadPrice(epoch);
    } catch (error) {
      if (this.valid(epoch) && request === this.selectionRequest) this.error(error, true);
    } finally {
      if (this.valid(epoch) && request === this.selectionRequest) {
        this.state = { ...this.state, isLoadingServices: false };
        this.emitState();
      }
    }
  }
  private async loadPrice(epoch: number): Promise<void> {
    const { selectedCountry: country, selectedService: service } = this.state;
    if (!country || !service) return;
    this.cancelPriceQuote();
    const request = ++this.priceRequest;
    const controller = new AbortController();
    this.priceController = controller;
    this.state = {
      ...this.state,
      isLoadingPrice: true,
      quotedPriceSats: null,
      priceLoadFailed: false,
      priceError: null,
    };
    this.emitState();
    try {
      const quote = await this.api.getQuote(country.id, service.code, controller.signal);
      if (!this.valid(epoch) || request !== this.priceRequest) return;
      this.priceRetryAt = 0;
      this.state = { ...this.state, quotedPriceSats: quote.priceSats };
    } catch (error) {
      if (this.valid(epoch) && request === this.priceRequest) {
        logger.warn(
          LOG_TAG,
          'Price lookup failed',
          error instanceof Sms4SatsHttpError ? { status: error.status } : { kind: 'transport' },
        );
        const message = normalizeSms4SatsQuoteError(error);
        this.priceRetryAt = isRetryableSms4SatsQuoteError(error)
          ? Date.now() +
            Math.max(30000, error instanceof Sms4SatsHttpError ? error.retryAfterMs : 0)
          : Infinity;
        this.state = {
          ...this.state,
          priceLoadFailed: true,
          priceError: message,
          services:
            error instanceof Sms4SatsHttpError && error.code === 'UNAVAILABLE'
              ? this.state.services.filter(item => item.code !== service.code)
              : this.state.services,
        };
        this.emitState();
      }
    } finally {
      if (this.valid(epoch) && request === this.priceRequest) {
        this.priceController = null;
        this.state = { ...this.state, isLoadingPrice: false };
        this.emitState();
      }
    }
  }

  private async refreshOrder(order: Sms4SatsActiveOrder, epoch: number): Promise<void> {
    const requestedSnapshot = this.state.orders.find(
      item => item.orderId === order.orderId,
    )?.snapshot;
    try {
      const snapshot = await this.api.getOrder(order.orderId, order.accessToken);
      await this.commitOrder(
        { ...order, snapshot, recoveryRequired: !KNOWN_STATUSES.has(snapshot.status) || undefined },
        epoch,
        false,
        requestedSnapshot,
      );
    } catch (error) {
      if (error instanceof Sms4SatsHttpError && [401, 403, 404].includes(error.status))
        await this.commitOrder({ ...order, recoveryRequired: true }, epoch, true);
      throw error;
    }
  }
  private startPolling(): void {
    if (
      !this.foreground ||
      !this.hydrated ||
      this.pollTimer ||
      this.polling ||
      !this.state.orders.some(order => !order.archived && !isSms4SatsTerminal(order))
    )
      return;
    if (!this.clock)
      this.clock = setInterval(() => {
        this.state = { ...this.state, nowMs: Date.now() };
        this.emitState();
      }, 1000);
    void this.poll(this.epoch);
  }
  private stopPolling(): void {
    if (this.pollTimer) clearTimeout(this.pollTimer);
    if (this.clock) clearInterval(this.clock);
    this.pollTimer = null;
    this.clock = null;
  }
  private async poll(epoch: number): Promise<void> {
    if (!this.valid(epoch) || !this.foreground) return;
    this.polling = true;
    let delay = 5000;
    try {
      for (const order of this.state.orders.filter(
        order => !order.archived && !isSms4SatsTerminal(order),
      )) {
        if (!this.valid(epoch) || !this.foreground) return;
        await this.refreshOrder(order, epoch);
      }
      this.pollDelay = 5000;
    } catch (error) {
      logger.warn(
        LOG_TAG,
        'Order refresh failed',
        error instanceof Sms4SatsHttpError ? { status: error.status } : { kind: 'transport' },
      );
      this.pollDelay = Math.min(60000, this.pollDelay * 2);
      delay = Math.max(
        this.pollDelay + Math.floor(Math.random() * 1000),
        error instanceof Sms4SatsHttpError ? error.retryAfterMs : 0,
      );
      if (this.valid(epoch)) {
        this.state = { ...this.state, failureMessage: normalizeSms4SatsError(error) };
        this.emitState();
      }
    } finally {
      this.polling = false;
      if (
        this.valid(epoch) &&
        this.foreground &&
        this.state.orders.some(order => !order.archived && !isSms4SatsTerminal(order))
      ) {
        this.pollTimer = setTimeout(() => {
          this.pollTimer = null;
          void this.poll(epoch);
        }, delay);
      } else if (this.valid(epoch)) this.stopPolling();
      else this.startPolling();
    }
  }
}
export const sms4satsInternalService = new Sms4SatsInternalService();
