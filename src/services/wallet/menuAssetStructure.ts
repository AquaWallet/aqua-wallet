/**
 * Separate from useMenuAssets so Jest can load it without the useWallet native chain.
 */

import { Asset, AssetId, AssetMenuType, type AssetUiModel } from './types';
import { exchangeRateService } from '../price/ExchangeRateService';
// Deep imports — the utils barrel pulls useUtils → appService → native modules.
import { utilsService } from '../utils/UtilsService';
import type { DisplayUnit } from '../utils/units/types';
import type { CurrencyCode } from '../utils/types';

/** Virtual parent Asset for the expandable "Tether USDT" group (not in ASSET_REGISTRY). */
const USDT_PARENT_ASSET = new Asset({
  id: AssetId.USDT_TETHER,
  ticker: 'USDT',
  name: 'Tether USDT',
  precision: 8,
  order: 3,
  network: 'liquid',
});

/**
 * Build asset structure for Send or Receive menu
 *
 * @param assetsList - Menu assets in final display order (see buildMenuAssetList)
 * @param getBalance - Balance lookup in satoshis (smallest unit)
 */
export const buildAssetStructure = (
  type: AssetMenuType,
  displayUnit: DisplayUnit,
  currency: CurrencyCode,
  assetsList: Asset[],
  getBalance: (asset: Asset) => number,
): Map<AssetUiModel, AssetUiModel[]> => {
  const structure = new Map<AssetUiModel, AssetUiModel[]>();
  const showBalance = type === AssetMenuType.SEND;

  const toUiModel = (asset: Asset): AssetUiModel => {
    let formattedBalance: string | undefined;
    let fiatBalance: string | undefined;

    if (showBalance) {
      // Lightning uses L-BTC balance (via Boltz submarine swaps)
      const balance = getBalance(asset.isLightning() ? Asset.fromId(AssetId.LBTC) : asset);
      const rate = exchangeRateService.getGlobalRate();

      formattedBalance = utilsService.format.crypto(balance, asset, displayUnit, currency, {
        compactStablecoin: true,
      });

      if (rate && asset.hasFiatRate()) {
        const fiatAmount = exchangeRateService.satoshiToFiat(balance);
        fiatBalance = utilsService.format.fiat(fiatAmount, rate.currency);
      }
    }

    const showsUnit = showBalance && (asset.isBTC() || asset.isLBTC());

    return {
      asset,
      subtitle: showsUnit
        ? utilsService.units.getAssetUnitLabel(asset, displayUnit)
        : asset.getSelectorSubtitle(type),
      formattedBalance,
      formattedFiatBalance: fiatBalance || '',
    };
  };

  assetsList.forEach(asset => {
    if (asset.isUsdtLiquid()) {
      // The USDt parent takes L-USDt's slot so regionals stay below the group (Map keeps insertion order)
      const liquidUsdt = toUiModel(asset);
      const usdtChildren: AssetUiModel[] = [
        liquidUsdt,
        ...Asset.altUsdtVariants.map(variant => ({
          asset: variant,
          subtitle: variant.getSelectorSubtitle(type),
        })),
      ];

      structure.set(
        {
          asset: USDT_PARENT_ASSET,
          subtitle: '',
          formattedBalance: liquidUsdt.formattedBalance,
          formattedFiatBalance: liquidUsdt.formattedFiatBalance,
        },
        usdtChildren,
      );
      return;
    }

    structure.set(toUiModel(asset), []);
  });

  return structure;
};
