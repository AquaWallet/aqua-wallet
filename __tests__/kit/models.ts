import type { Sms4SatsActiveOrder, Sms4SatsOrderSnapshot } from '../../src/plugins/sms4sats/types';

import { SavedGiftCard } from '../../src/services/database/models/SavedGiftCard';
import { SwapOrder } from '../../src/services/database/models/SwapOrder';
import { TransactionMetadata } from '../../src/services/database/models/TransactionMetadata';

// Every field set, each scalar distinct, so a reader that drops or swaps a column shows in the diff.
// Frozen: copy before changing a field (`new SwapOrder({ ...FULL_SWAP_ORDER, status })`).

type SwapOrderFields = Omit<SwapOrder, 'isPegOrder' | 'isPegIn' | 'isActive' | 'isTerminal'>;

export const FULL_SWAP_ORDER: SwapOrder = Object.freeze(
  new SwapOrder({
    orderId: 'full-swap-order',
    walletId: '0a1b2c3d',
    fromAsset: 'lbtc',
    toAsset: 'lightning',
    depositAddress: 'deposit-address',
    depositExtraId: 'deposit-extra-id',
    settleAddress: 'settle-address',
    settleExtraId: 'settle-extra-id',
    depositAmount: '100250',
    settleAmount: '100000',
    serviceFeeType: 'percentage',
    serviceFeeValue: '0.1',
    depositNetworkFee: '27',
    settleNetworkFee: '19',
    status: 'waiting',
    serviceType: 'boltz',
    swapType: 'lightning_swap',
    orderType: 'fixed',
    refundAddress: 'refund-address',
    invoice: 'lightning-invoice',
    htlcLocktime: 3_412_000,
    pegStatusJson: {
      orderId: 'full-swap-order',
      pegIn: true,
      depositAddress: 'deposit-address',
      receiveAddress: 'settle-address',
      createdAt: 1_760_000_000_000,
      expiresAt: 1_760_086_400_000,
      transactions: [
        {
          txHash: 'onchain-tx-hash',
          vout: 1,
          amount: 100250,
          status: 'Done',
          txState: 'Done',
          txStateCode: 3,
          detectedConfs: 2,
          totalConfs: 2,
          createdAt: 1_760_000_030_000,
          payoutTxid: 'payout-tx-hash',
        },
      ],
    },
    lnurlSource: 'satoshi@example.com',
    receiptUrl: 'https://example.com/receipt/1',
    lnSwapKeyIndex: 0,
    boltzSwapScript: '{"swapTree":"swap-tree"}',
    lnLockupAmount: 9_950,
    lnApiUrl: 'https://ln-provider.example.com/v2',
    lnProviderName: 'Example LN',
    onchainTxHash: 'onchain-tx-hash',
    payoutTxHash: 'payout-tx-hash',
    claimTxHash: 'claim-tx-hash',
    refundTxHash: 'refund-tx-hash',
    claimTxHex: 'claim-tx-hex',
    refundTxHex: 'refund-tx-hex',
    exchangeRate: '0.9975',
    fiatRateAtExecution: '97000.12',
    currencyAtExecution: 'USD',
    errorMessage: 'error-message',
    createdAt: new Date(1_760_000_000_000),
    updatedAt: new Date(1_760_000_060_000),
    expiresAt: new Date(1_760_086_400_000),
  } satisfies Required<SwapOrderFields>),
);

export const FULL_TX_METADATA: TransactionMetadata = Object.freeze(
  new TransactionMetadata({
    txHash: 'full-tx-hash',
    walletId: FULL_SWAP_ORDER.walletId,
    assetId: 'lbtc',
    network: 'liquid',
    txType: 'submarine_swap',
    receiveAddress: 'receive-address',
    swapOrderId: FULL_SWAP_ORDER.orderId,
    note: 'note',
    fiatRateAtExecution: '97000.12',
    currencyAtExecution: 'USD',
    assetFee: '45',
    blindingData: '100000000,ce09,aa,bb',
    createdAt: new Date(1_760_000_000_000),
    updatedAt: new Date(1_760_000_060_000),
  } satisfies Required<TransactionMetadata>),
);

export const FULL_SAVED_GIFT_CARD: SavedGiftCard = Object.freeze(
  new SavedGiftCard({
    walletId: FULL_SWAP_ORDER.walletId,
    provider: 'usebitcoin',
    cardId: 'card-id',
    createdAt: new Date(1_760_000_000_000),
    updatedAt: new Date(1_760_000_060_000),
  } satisfies Required<SavedGiftCard>),
);

export function sms4SatsSnapshot(status = 'pending_payment'): Sms4SatsOrderSnapshot {
  return {
    orderId: 'order-1',
    status,
    country: '151',
    service: 'tg',
    priceSats: 350,
    createdAt: new Date().toISOString(),
    messages: [],
    cancellation: { eligible: true, availableAt: null },
  };
}
export function sms4SatsOrder(status = 'pending_payment'): Sms4SatsActiveOrder {
  return {
    orderId: 'order-1',
    walletId: 'wallet-a',
    invoice: 'private-invoice',
    accessToken: 'private-token',
    country: { id: 'auto', name: 'Auto-select' },
    service: { code: 'tg', name: 'Telegram' },
    createdAt: Date.now(),
    priceSats: 350,
    paymentStarted: false,
    snapshot: sms4SatsSnapshot(status),
  };
}
