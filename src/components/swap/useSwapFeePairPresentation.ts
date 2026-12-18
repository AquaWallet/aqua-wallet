import { useMemo } from 'react';
import { DisplayUnit, useTranslation, useUtils } from '../../services';
import type {
  Asset,
  SwapFeeBreakdown,
  SwapFeeDualAmount,
  SwapFeePairPresentation,
} from '../../services';

export type SwapFeePairRowKey = 'rate' | 'service' | 'network';

export interface SwapFeePairRow {
  key: SwapFeePairRowKey;
  title: string;
  primary: string;
  secondary: string;
}

export interface SwapFeePairPresentationResult {
  pair: SwapFeePairPresentation | undefined;
  pairTotal: { primary: string; secondary: string } | null;
  pairRows: SwapFeePairRow[];
}

export interface SwapFeePairFormatOptions {
  compactStablecoin?: boolean;
  leadingAsset?: Asset;
}

function formatDual(
  dual: SwapFeeDualAmount,
  format: ReturnType<typeof useUtils>['format'],
  displayUnit: DisplayUnit | undefined,
  { compactStablecoin, leadingAsset }: SwapFeePairFormatOptions,
): { primary: string; secondary: string } {
  const feeAssetAmount = format.crypto(dual.primaryAmount, dual.primaryAsset, displayUnit, {
    withTicker: true,
    compactStablecoin,
  });
  const otherAssetAmount = format.crypto(dual.secondaryAmount, dual.secondaryAsset, displayUnit, {
    withTicker: true,
    compactStablecoin,
  });
  return leadingAsset?.id === dual.secondaryAsset.id
    ? { primary: otherAssetAmount, secondary: feeAssetAmount }
    : { primary: feeAssetAmount, secondary: otherAssetAmount };
}

function buildPairRows(
  pair: SwapFeePairPresentation,
  format: ReturnType<typeof useUtils>['format'],
  displayUnit: DisplayUnit | undefined,
  options: SwapFeePairFormatOptions,
  t: ReturnType<typeof useTranslation>['t'],
): SwapFeePairRow[] {
  const rows: SwapFeePairRow[] = [];
  if (pair.serviceFeeRate != null && pair.serviceFeeRate > 0) {
    rows.push({
      key: 'rate',
      title: t('swapFeeRate'),
      primary: t('swapFeeRatePercent', { percent: format.percent(pair.serviceFeeRate * 100) }),
      secondary: '',
    });
  }
  if (pair.service) {
    const amounts = formatDual(pair.service, format, displayUnit, options);
    rows.push({
      key: 'service',
      title: t('swapFee'),
      primary: amounts.primary,
      secondary: amounts.secondary,
    });
  }
  if (pair.network) {
    const amounts = formatDual(pair.network, format, displayUnit, options);
    rows.push({
      key: 'network',
      title: t('networkFee'),
      primary: amounts.primary,
      secondary: amounts.secondary,
    });
  }
  return rows;
}

export function useSwapFeePairPresentation(
  breakdown: SwapFeeBreakdown,
  displayUnit?: DisplayUnit,
  { compactStablecoin = false, leadingAsset }: SwapFeePairFormatOptions = {},
): SwapFeePairPresentationResult {
  const { format } = useUtils();
  const { t } = useTranslation();

  return useMemo(() => {
    const pair = breakdown.pairPresentation;
    if (!pair) {
      return { pair: undefined, pairTotal: null, pairRows: [] };
    }
    return {
      pair,
      pairTotal: formatDual(pair.total, format, displayUnit, { compactStablecoin, leadingAsset }),
      pairRows: buildPairRows(pair, format, displayUnit, { compactStablecoin, leadingAsset }, t),
    };
  }, [breakdown.pairPresentation, format, displayUnit, compactStablecoin, leadingAsset, t]);
}
