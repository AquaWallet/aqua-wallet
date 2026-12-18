import { useCallback, useMemo } from 'react';
import {
  useTranslation,
  useUtils,
  type Asset,
  type CrossChainProviderOption,
} from '../../services';
import type { SwapProviderRow } from './SwapProviderSheet';

export interface SwapProviderDisplay {
  range: string;
  rangeWithLabel: string;
  fee: string;
}

export interface SwapProviderRowsResult {
  rows: SwapProviderRow[];
  describe: (option: CrossChainProviderOption) => SwapProviderDisplay;
}

export function useSwapProviderRows(
  options: readonly CrossChainProviderOption[],
  limitsAsset: Asset,
): SwapProviderRowsResult {
  const { format, units } = useUtils();
  const { t } = useTranslation();

  const describe = useCallback(
    (option: CrossChainProviderOption): SwapProviderDisplay => {
      const boundOpts = { compactStablecoin: true };
      const min = format.crypto(option.minAmount, limitsAsset, undefined, boundOpts);
      const max = format.crypto(option.maxAmount, limitsAsset, undefined, boundOpts);
      const range = `${min} - ${max} ${units.getAssetUnitLabel(limitsAsset)}`;
      return {
        range,
        rangeWithLabel: t('swapProviderRangeLabel', { range }),
        fee:
          option.feePercent > 0
            ? t('swapProviderFeePercent', { percent: format.percent(option.feePercent) })
            : '',
      };
    },
    [format, units, limitsAsset, t],
  );

  const rows = useMemo<SwapProviderRow[]>(
    () =>
      options.map(option => {
        const display = describe(option);
        return {
          serviceType: option.serviceType,
          name: option.name,
          range: display.range,
          fee: display.fee,
        };
      }),
    [options, describe],
  );

  return { rows, describe };
}

/** A percent of 0 means the provider's percent is unknown, not a free swap. */
export function useServiceFeePercentDisplay(feePercent: number): string {
  const { format } = useUtils();
  const { t } = useTranslation();
  return feePercent > 0 ? t('swapFeeRatePercent', { percent: format.percent(feePercent) }) : '—';
}
