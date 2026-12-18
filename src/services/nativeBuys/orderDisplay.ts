import { isValidCurrencyCode } from '../settings/types';
import type { CurrencyCode } from '../utils/types';
import { DisplayUnit } from '../utils/units';
import { utilsService } from '../utils/UtilsService';
import { Asset, AssetId } from '../wallet/types';
import type { RampOrder } from './types';

const BTC_ASSET = Asset.fromId(AssetId.BTC);

const isNumeric = (raw: string): boolean => Number.isFinite(Number(raw));

/** `amountToPay` in `currencyToPay`; echoed as sent when the app cannot format it. */
export function formatRampPayAmount({
  amountToPay,
  currencyToPay,
}: Pick<RampOrder, 'amountToPay' | 'currencyToPay'>): string {
  const currency = currencyToPay.toUpperCase();
  return isNumeric(amountToPay) && isValidCurrencyCode(currency)
    ? utilsService.format.fiat(utilsService.parse.rawFiat(amountToPay), currency)
    : `${amountToPay} ${currencyToPay}`.trim();
}

/** `amountToReceiveBtc` in the wallet's display unit. */
export function formatRampReceiveAmount(
  { amountToReceiveBtc }: Pick<RampOrder, 'amountToReceiveBtc'>,
  displayUnit: DisplayUnit,
  currency: CurrencyCode,
  { withTicker = true }: { withTicker?: boolean } = {},
): string {
  if (!isNumeric(amountToReceiveBtc)) {
    return withTicker ? `${amountToReceiveBtc} BTC` : amountToReceiveBtc;
  }
  const sats = utilsService.parse.rawToSmallestUnit(amountToReceiveBtc, BTC_ASSET, DisplayUnit.BTC);
  return utilsService.format.crypto(sats, BTC_ASSET, displayUnit, currency, { withTicker });
}

export function rampReceiveUnitLabel(displayUnit: DisplayUnit): string {
  return utilsService.units.getAssetUnitLabel(BTC_ASSET, displayUnit);
}
