import {
  Asset,
  AssetId,
  CurrencyCode,
  ServiceType,
  buildCrossChainSendFees,
  useExchangeRate,
  useTranslation,
  useUtils,
} from '../../services';
import type { CrossChainSendFeeKind } from '../../services';
import type { FeeRow } from '../swap/SwapFeeBreakdownCard';
import { useServiceFeePercentDisplay } from '../swap/useSwapProviderRows';

const USDT_DISPLAY_STEP = 0.01;

export interface CrossChainSendFeeInput {
  serviceFee: number;
  networkFee: number;
  /** L-USDt when `isTaxiFee`, else L-BTC sats. */
  sendFeeAmount: number | null;
  isTaxiFee: boolean;
  serviceType?: string;
  providerName: string;
  feePercent: number;
  deliverAsset: Asset;
  currency?: CurrencyCode;
}

export interface CrossChainSendFeeRows {
  total: string | null;
  rows: FeeRow[];
  explainedRow: CrossChainSendFeeKind | null;
}

export function useCrossChainSendFeeRows(
  input: CrossChainSendFeeInput | null,
): CrossChainSendFeeRows | null {
  const { format, units } = useUtils();
  const { t } = useTranslation();
  const feePercentDisplay = useServiceFeePercentDisplay(input?.feePercent ?? 0);
  const { rate: usdRate, satoshiToFiat: satoshiToUsd } = useExchangeRate(CurrencyCode.USD);

  if (!input) return null;

  const lusdtAsset = Asset.fromId(AssetId.USDT_LIQUID);
  // An L-BTC fee is priced in USD and taken 1:1 as USDt, at the current rate.
  let sendNetworkFee: number | null = null;
  if (input.sendFeeAmount !== null && input.isTaxiFee) {
    sendNetworkFee = input.sendFeeAmount;
  } else if (input.sendFeeAmount !== null && usdRate !== null) {
    sendNetworkFee = units.convertToSmallestUnit(satoshiToUsd(input.sendFeeAmount), lusdtAsset);
  }
  const formatUsdt = (value: number) =>
    format.crypto(
      value,
      lusdtAsset,
      undefined,
      { withTicker: true, compactStablecoin: true, revealSubCent: true },
      input.currency,
    );

  const breakdown = buildCrossChainSendFees({
    serviceFee: input.serviceFee,
    networkFee: input.networkFee,
    sendNetworkFee: sendNetworkFee ?? 0,
    displayStep: units.convertToSmallestUnit(USDT_DISPLAY_STEP, lusdtAsset),
  });
  const providerReportsNetworkFee = input.serviceType === ServiceType.CHANGELLY;
  const titles: Record<CrossChainSendFeeKind, string> = {
    provider: t('crossChainSendProviderFee', { provider: input.providerName }),
    destinationNetwork: t('crossChainSendNetworkFee', {
      network: input.deliverAsset.getNetworkDisplayName(),
    }),
    sendNetwork: input.isTaxiFee ? t('sideSwapFee') : t('liquidNetworkFee'),
  };
  const networkFeeShown = breakdown.rows.some(row => row.kind === 'destinationNetwork');
  const explainedRow: CrossChainSendFeeKind | null = !providerReportsNetworkFee
    ? 'provider'
    : networkFeeShown
    ? 'destinationNetwork'
    : null;

  const rateRows: FeeRow[] =
    providerReportsNetworkFee && input.feePercent > 0
      ? [
          {
            key: 'rate',
            title: t('crossChainSendProviderFeeRate', { provider: input.providerName }),
            amount: feePercentDisplay,
            emphasized: true,
          },
        ]
      : [];
  const amountRows = breakdown.rows.map(
    (row): FeeRow => ({
      key: row.kind,
      title: titles[row.kind],
      amount: formatUsdt(row.amount),
      emphasized: true,
    }),
  );

  return {
    total: sendNetworkFee !== null ? formatUsdt(breakdown.total) : null,
    rows: [...rateRows, ...amountRows],
    explainedRow,
  };
}
