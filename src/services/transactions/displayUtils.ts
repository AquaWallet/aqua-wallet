/**
 * Shared display helpers for transaction rows (real and ghost).
 *
 * Ghost rows must render identically to the real GDK rows that replace them,
 * so the formatting rules shared by mapTransaction and the ghost builders live
 * here in one place instead of being copy-pasted per builder.
 */

import { Asset, feeAssetIdFor } from '../wallet/types';
import { utilsService } from '../utils/UtilsService';
import { exchangeRateService } from '../price/ExchangeRateService';
import type { ExchangeRateData } from '../price/exchangeTypes';
import type { CurrencyCode } from '../utils/types';
import { DisplayUnit } from '../utils/units';
import { isValidCurrencyCode } from '../settings/types';
import type { FiatRateSnapshot, Transaction } from './types';
import type { SignMode, SignedFormatOptions } from '../utils/format';
import { TransactionType } from './types';
import { t } from '../../i18n';

/** A snapshot only exists when both parts are usable, so no caller has to re-validate it. */
function makeSnapshot(rate: number, currency?: string): FiatRateSnapshot | undefined {
  if (!Number.isFinite(rate) || rate <= 0) return undefined;
  return currency && isValidCurrencyCode(currency) ? { rate, currency } : undefined;
}

function toFiatRateSnapshot(rate: ExchangeRateData | null): FiatRateSnapshot | undefined {
  return rate ? makeSnapshot(rate.rate, rate.currency) : undefined;
}

/**
 * Sign policy for transaction amount displays: SEND/SWAP/PEG show '-' when the
 * underlying amount is negative, RECEIVE/FEE/REDEPOSIT never show a sign.
 */
export function transactionSignMode(type: TransactionType): SignMode {
  return type === TransactionType.SEND ||
    type === TransactionType.SWAP ||
    type === TransactionType.PEG
    ? 'auto'
    : 'never';
}

/**
 * One press-time snapshot from the live cache (selected currency, else global),
 * so persisted Value at Time matches the shown fiat and a cold rate can't throw.
 */
export function captureFiatRateSnapshot(
  inputCurrency?: CurrencyCode,
): FiatRateSnapshot | undefined {
  const liveRate =
    (inputCurrency ? exchangeRateService.getCachedRateFor(inputCurrency) : null) ??
    exchangeRateService.getGlobalRate();
  return toFiatRateSnapshot(liveRate);
}

export function fiatRateSnapshotFromRaw(raw: {
  fiatRateAtExecution?: string;
  currencyAtExecution?: string;
}): FiatRateSnapshot | undefined {
  return makeSnapshot(Number(raw.fiatRateAtExecution), raw.currencyAtExecution);
}

/** Shared gate for the two helpers below: both reject bad rates identically and
 *  format in the passed rate's currency, never a global one. `amount` should be
 *  the true signed value — sign/approx are applied by the formatter, not the caller. */
function formatFiatAtRate(
  amount: number,
  asset: Asset,
  rate: number,
  currency: CurrencyCode,
  options: SignedFormatOptions = {},
): string | undefined {
  if (!asset.isBtcLike() || !Number.isFinite(rate) || rate <= 0) return undefined;
  const fiat = utilsService.units.convertSatsToUnit(amount, DisplayUnit.BTC) * rate;
  return Number.isFinite(fiat) && fiat !== 0
    ? utilsService.format.fiat(fiat, currency, options)
    : undefined;
}

/** Tx-row fiat. Uses the passed rate — not a hidden global/cache value. */
export function formatTransactionFiat(
  amount: number,
  asset: Asset,
  rate: ExchangeRateData | null,
  options: SignedFormatOptions = {},
): string | undefined {
  return rate ? formatFiatAtRate(amount, asset, rate.rate, rate.currency, options) : undefined;
}

export function formatFiatAtSnapshot(
  amount: number,
  asset: Asset,
  snapshot: FiatRateSnapshot,
): string | undefined {
  return formatFiatAtRate(amount, asset, snapshot.rate, snapshot.currency);
}

export interface FormattedFee {
  feeFormatted: string;
  feeAmountFiat: string | undefined;
}

export type FeeFiatSource =
  | { kind: 'live'; rate: ExchangeRateData | null }
  | { kind: 'snapshot'; snapshot: FiatRateSnapshot | undefined; approx: boolean };

/**
 * In-asset (Taxi) fees format against the tx asset and never get a fiat conversion.
 * List and ghost rows convert at the live global rate; the receipt converts at the
 * press-time snapshot.
 */
export function formatTransactionFee(
  feeAmount: number,
  txAsset: Asset,
  feeInAsset: boolean,
  displayUnit: DisplayUnit,
  currency: CurrencyCode,
  fiat: FeeFiatSource,
): FormattedFee {
  const feeAsset = Asset.fromId(feeAssetIdFor(txAsset, feeInAsset));

  const feeFormatted = utilsService.format.crypto(feeAmount, feeAsset, displayUnit, currency, {
    withTicker: true,
  });

  let feeAmountFiat: string | undefined;
  if (feeInAsset) {
    feeAmountFiat = undefined;
  } else if (fiat.kind === 'live') {
    // satoshiToFiat converts at the global rate; the passed rate only supplies the currency label.
    feeAmountFiat = fiat.rate
      ? utilsService.format.fiat(exchangeRateService.satoshiToFiat(feeAmount), fiat.rate.currency)
      : undefined;
  } else {
    feeAmountFiat = fiat.snapshot
      ? formatFiatAtRate(feeAmount, feeAsset, fiat.snapshot.rate, fiat.snapshot.currency, {
          approx: fiat.approx,
        })
      : undefined;
  }

  return { feeFormatted, feeAmountFiat };
}

export function formatValueAtTime(transaction: Transaction): string | undefined {
  const { fiatRateSnapshot, amount, asset } = transaction;
  return fiatRateSnapshot
    ? formatFiatAtSnapshot(Math.abs(amount), asset, fiatRateSnapshot)
    : undefined;
}

export const CONFIRMATIONS_DISPLAY_CAP = 6;

export function formatConfirmations(confirmations: number): string {
  return confirmations >= CONFIRMATIONS_DISPLAY_CAP
    ? t('transactionConfirmationsCapped', { cap: CONFIRMATIONS_DISPLAY_CAP })
    : t('transactionConfirmations', { count: confirmations });
}

export function parseTxHashKey(txHashKey: string): Set<string> {
  return new Set(txHashKey ? txHashKey.split(',') : []);
}
