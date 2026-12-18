import { utilsService } from '../../src/services/utils/UtilsService';
import { DisplayUnit } from '../../src/services/utils/units';
import { CurrencyCode } from '../../src/services/utils/types';
import type { Asset } from '../../src/services/wallet/types';
import type { CryptoFormatOptions } from '../../src/services/utils/format';

export function smsTestUtils() {
  return {
    date: utilsService.date,
    displayUnit: DisplayUnit.Sats,
    currency: CurrencyCode.USD,
    format: {
      amount: utilsService.format.amount,
      fiat: (amount: number) => utilsService.format.fiat(amount, CurrencyCode.USD),
      crypto: (
        amount: number,
        asset: Asset,
        unit = DisplayUnit.Sats,
        options?: CryptoFormatOptions,
      ) => utilsService.format.crypto(amount, asset, unit, CurrencyCode.USD, options),
    },
    units: {
      getAssetUnitLabel: (asset: Asset) =>
        utilsService.units.getAssetUnitLabel(asset, DisplayUnit.Sats),
    },
  };
}
