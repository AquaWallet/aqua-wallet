import type { TFunction } from 'i18next';
import { TransactionType, type FeePurpose, type Transaction } from './types';
import type { AquaTheme } from '../../theme/theme';
import type { Asset } from '../wallet/types';
import { GdkTransactionType, type GdkTransaction } from '../gdk/models/GdkTransaction';

export interface FeeRowAsset {
  liquidAssetId: string;
  purpose: FeePurpose;
}

/**
 * Liquid fees are paid in L-BTC, so a transaction that moves another asset (e.g. USDt) also
 * surfaces on the L-BTC asset page, where its only L-BTC movement is the fee. GDK types a Liquid
 * chip sweep (the chip's USDt in, the wallet's L-BTC out as the fee) `mixed`, not `incoming`.
 * Insertion order of `satoshi` keys is preserved, so the first matching entry wins.
 *
 * NOTE: relies on swap re-typing (`detectSwapTransaction`) having already run, so genuine
 * multi-asset swaps are `SWAP` (not `OUTGOING` or `MIXED`) and never reach this check.
 */
export function getFeeRowAsset(
  gdkTx: GdkTransaction,
  viewingAsset: Asset,
): FeeRowAsset | undefined {
  if (!viewingAsset.isLBTC()) {
    return undefined;
  }
  const lbtcLiquidId = viewingAsset.toLiquidId();
  const amounts = Object.entries(gdkTx.satoshi ?? {});

  if (gdkTx.type === GdkTransactionType.OUTGOING) {
    const sent = amounts.find(([assetId]) => assetId !== lbtcLiquidId);
    return sent ? { liquidAssetId: sent[0], purpose: 'send' } : undefined;
  }

  if (gdkTx.type === GdkTransactionType.MIXED) {
    const lbtcAmount = gdkTx.satoshi?.[lbtcLiquidId] ?? 0;
    const onlyPaidTheFee = lbtcAmount < 0 && -lbtcAmount <= (gdkTx.fee ?? 0);
    const received = onlyPaidTheFee
      ? amounts.find(([assetId, amount]) => assetId !== lbtcLiquidId && amount > 0)
      : undefined;
    return received ? { liquidAssetId: received[0], purpose: 'receive' } : undefined;
  }

  return undefined;
}

export const getStatusColor = (
  transaction: Transaction,
  theme: AquaTheme,
  alwaysSuccess: boolean = false,
): string => {
  if (transaction.isFailed) {
    return theme.colors.accentDanger;
  }

  if (transaction.isPending) {
    return theme.colors.accentBrand;
  }

  if (alwaysSuccess) {
    return theme.colors.accentSuccess;
  }

  return theme.colors.accentSuccess;
};

/** Extra context {@link getTransactionTitle} needs to name a transaction precisely. */
export interface TransactionTitleOptions {
  isTopUp?: boolean;
  /** Debit card / service address the top-up funded, interpolated into the title. */
  dcFundedAddress?: string;
  isRefund?: boolean;
  isChipSweep?: boolean;
}

/**
 * Get transaction screen title based on type and state
 * @param options - Extra context, see TransactionTitleOptions
 * @returns Localized screen title
 */
export const getTransactionTitle = (
  t: TFunction,
  type: TransactionType,
  isPending: boolean,
  options?: TransactionTitleOptions,
): string => {
  if (type === TransactionType.RECEIVE && options?.isChipSweep) {
    return t('transactionTitleChipSweep');
  }

  if (type === TransactionType.SEND && options?.isTopUp) {
    const card = options.dcFundedAddress ?? '';
    return isPending
      ? t('assetTransactionsTypeToppingUp', { card })
      : t('assetTransactionsTypeTopup', { card });
  }

  if (type === TransactionType.RECEIVE && options?.isRefund) {
    return t('refund');
  }

  switch (type) {
    case TransactionType.SEND:
      return isPending ? t('sending') : t('sent');
    case TransactionType.RECEIVE:
      return isPending ? t('receiving') : t('received');
    case TransactionType.SWAP:
    case TransactionType.PEG:
      return isPending ? t('swapping') : t('swapped');
    case TransactionType.REDEPOSIT:
      return isPending ? t('redepositing') : t('transactionTypeRedeposit');
    default:
      return t('transactionTitleDefault');
  }
};

/** One `#blinded=` run: the explorer reads the four fields in this order. */
export function blindingRun(
  value: number | bigint,
  assetId: string,
  valueBlinder: string,
  assetBlinder: string,
): string {
  return `${value},${assetId},${valueBlinder},${assetBlinder}`;
}

export function blindingDataFromSecrets(
  secrets: readonly { value: bigint; asset: string; valueBf: string; assetBf: string }[],
): string | undefined {
  if (secrets.length === 0) return undefined;
  return secrets
    .map(secret => blindingRun(secret.value, secret.asset, secret.valueBf, secret.assetBf))
    .join(',');
}

/**
 * The unblinded-explorer fragment with stored blinding data added: outputs only the sender could
 * unblind (another party's output of a Taxi or payjoin send) reach the explorer this way.
 */
export function appendStoredBlindingData(
  blindingUrl: string | undefined,
  txHash: string,
  stored: string,
): string {
  return blindingUrl ? `${blindingUrl},${stored}` : `${txHash}#blinded=${stored}`;
}
