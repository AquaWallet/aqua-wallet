import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { TranslationKey } from '../../../i18n';
import { Routes } from '../../../navigation';
import type { RootStackParamList } from '../../../navigation';
import type { CurrencyCode } from '../../utils/types';
import {
  RampVerificationStatus,
  type NativeBuysQuote,
  type RampOrderListItem,
  type RampProvider,
} from '../types';
import type { NativeBuysOrderSuccessRoute } from '../resolveOrderSuccessRoute';
import { nativeBuysService } from '../NativeBuysService';
import type { OrderDetailField, OrderDetailFieldContext } from '../orderDetail/types';

export interface VerificationBlockedMessageKeys {
  titleKey: TranslationKey;
  messageKey: TranslationKey;
  /** Literal message text that bypasses i18n, taking priority over `messageKey` when present. */
  message?: string;
}

export interface ProceedContext {
  quote: NativeBuysQuote;
  btcAddress: string;
  fiatCurrency: CurrencyCode;
  fiatAmount: number;
  /** Selected payment method when the quote offers more than one. */
  paymentMethod?: string | null;
  navigate: NativeStackNavigationProp<RootStackParamList>['navigate'];
}

export type ProceedResult =
  | { type: 'navigated' }
  | { type: 'blocked'; reason: string; detail?: string | null };

export interface NativeBuysProviderContext {
  region: string | null;
  fiatCurrency: CurrencyCode | null;
  fiatAmount: number;
}

/**
 * Shared placeholder shape for providers with no quote API of their own — the selection
 * page renders these with a "-" payout and they always sort to the end of the list.
 */
export const NO_QUOTE: Omit<NativeBuysQuote, 'provider'> = {
  id: null,
  rate: '',
  payout: '',
  methods: [],
  expiration: '',
  logo: '',
};

export function isNoQuote(quote: NativeBuysQuote): boolean {
  return quote.id === NO_QUOTE.id && quote.payout === NO_QUOTE.payout;
}

export interface NativeBuysProviderListing {
  readonly requiresJan3Auth: boolean;
  isAvailable(ctx: NativeBuysProviderContext): boolean;
  buildQuote(ctx: NativeBuysProviderContext): NativeBuysQuote | null;
  isVerificationRequired(ctx: NativeBuysProviderContext): Promise<boolean>;
}

export interface NativeBuysProviderPurchaseFlow {
  proceed(ctx: ProceedContext): Promise<ProceedResult>;
  /** Blocked-modal copy for a ProceedResult.blocked reason (+ optional detail). */
  getBlockedMessageKeys(reason: string, detail?: string | null): VerificationBlockedMessageKeys;
}

export interface NativeBuysProviderOrderLifecycle {
  getOrderSuccessRoute(): NativeBuysOrderSuccessRoute;
  getDestinationCurrencyCode(order: RampOrderListItem): string;
  getOrderDetailFields(order: RampOrderListItem, ctx: OrderDetailFieldContext): OrderDetailField[];
  refreshOrderDetail(order: RampOrderListItem): Promise<RampOrderListItem>;
}

export abstract class NativeBuysProviderHandler
  implements
    NativeBuysProviderListing,
    NativeBuysProviderPurchaseFlow,
    NativeBuysProviderOrderLifecycle
{
  abstract readonly provider: RampProvider;
  /** Shown in the provider list; the logo initials fall back from it. */
  abstract readonly name: string;
  /**
   * Orders placed through our backend (`nativeBuysService.createOrder`) need a JAN3 session, so this
   * defaults to true; providers that hand off without our backend override it.
   */
  readonly requiresJan3Auth: boolean = true;

  /** Backend-quoted providers are gated by the quotes endpoint; rule-based ones override this. */
  isAvailable(_ctx: NativeBuysProviderContext): boolean {
    return true;
  }

  /** A synthetic quote row for providers the quotes endpoint does not serve; null opts out. */
  buildQuote(_ctx: NativeBuysProviderContext): NativeBuysQuote | null {
    return null;
  }

  /** Checked up front so the provider list can flag verification before the user taps in. */
  async isVerificationRequired(_ctx: NativeBuysProviderContext): Promise<boolean> {
    return false;
  }

  abstract proceed(ctx: ProceedContext): Promise<ProceedResult>;

  getBlockedMessageKeys(reason: string, _detail?: string | null): VerificationBlockedMessageKeys {
    switch (reason) {
      case RampVerificationStatus.PENDING_USER_ACTION:
        return {
          titleKey: 'nativeBuysVerificationPendingUserActionTitle',
          messageKey: 'nativeBuysVerificationPendingUserActionMessage',
        };
      case RampVerificationStatus.PENDING_PROVIDER_ACTION:
        return {
          titleKey: 'nativeBuysVerificationPendingProviderActionTitle',
          messageKey: 'nativeBuysVerificationPendingProviderActionMessage',
        };
      case RampVerificationStatus.UNVERIFIED:
        return {
          titleKey: 'nativeBuysVerificationUnverifiedTitle',
          messageKey: 'nativeBuysVerificationUnverifiedMessage',
        };
      case RampVerificationStatus.UNAVAILABLE:
        return {
          titleKey: 'nativeBuysVerificationUnavailableTitle',
          messageKey: 'nativeBuysVerificationUnavailableMessage',
        };
      default:
        return {
          titleKey: 'nativeBuysVerificationBlockedTitle',
          messageKey: 'nativeBuysVerificationBlockedMessage',
        };
    }
  }

  getOrderSuccessRoute(): NativeBuysOrderSuccessRoute {
    return Routes.NATIVE_BUYS_ORDER_SUCCESS;
  }

  getDestinationCurrencyCode(_order: RampOrderListItem): string {
    return 'BTC';
  }

  /** Provider-specific rows appended after the common ones. */
  getOrderDetailFields(
    _order: RampOrderListItem,
    _ctx: OrderDetailFieldContext,
  ): OrderDetailField[] {
    return [];
  }

  async refreshOrderDetail(order: RampOrderListItem): Promise<RampOrderListItem> {
    const updated = await nativeBuysService.refreshOrder(order);
    return updated ?? order;
  }
}
