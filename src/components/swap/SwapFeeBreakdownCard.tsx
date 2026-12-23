/**
 * Review collapses the fee breakdown, while receipts show all rows because they are already behind More Details.
 */

import React, { useMemo, useState } from 'react';
import { View, StyleSheet, TouchableOpacity } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import {
  DisplayUnit,
  CurrencyCode,
  SwapType,
  useUtils,
  useExchangeRate,
  useTranslation,
} from '../../services';
import type { SwapFeeBreakdown, SwapFeeComponent, SwapFeeKind } from '../../services';
import { AquaText } from '../Text/AquaText';
import { AquaIcon } from '../Icon/AquaIcon';
import { AquaCard } from '../Card/AquaCard';
import { AquaListItem } from '../ListItem/AquaListItem';
import { AquaSkeleton } from '../AquaSkeleton/AquaSkeleton';
import { useSwapFeePairPresentation } from './useSwapFeePairPresentation';
import type { SwapFeePairRowKey } from './useSwapFeePairPresentation';

type FeeBreakdownVariant = 'review' | 'receipt';

export interface SwapFeeBreakdownCardProps {
  breakdown: SwapFeeBreakdown;
  displayUnit?: DisplayUnit;
  currency?: CurrencyCode;
  variant?: FeeBreakdownVariant;
}

export interface FeeRow {
  key: string;
  title: string;
  subtitle?: string;
  amount?: string;
  detail?: string;
  emphasized?: boolean;
  onInfoPress?: () => void;
}

export interface FeeRowsCardProps {
  totalPrimary: string | null;
  totalSecondary?: string;
  rows: readonly FeeRow[];
  variant?: FeeBreakdownVariant;
  elevation?: number;
}

export const FeeRowsCard: React.FC<FeeRowsCardProps> = ({
  totalPrimary,
  totalSecondary,
  rows,
  variant = 'review',
  elevation,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const [isExpanded, setIsExpanded] = useState(false);
  const isReceipt = variant === 'receipt';
  const canExpand = rows.length > 0;
  const showRows = isReceipt || isExpanded;

  return (
    <AquaCard.surface borderRadius={8} elevation={elevation}>
      {isReceipt ? (
        <AquaListItem
          title={t('totalFees')}
          titleTrailing={totalPrimary ?? undefined}
          titleTrailingColor={theme.colors.textPrimary}
          subtitleTrailing={totalSecondary}
          showSeparator={rows.length > 0}
        />
      ) : (
        <TouchableOpacity
          style={styles.header}
          onPress={() => setIsExpanded(!isExpanded)}
          disabled={!canExpand}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityState={{ expanded: isExpanded, disabled: !canExpand }}
        >
          <AquaText.body1SemiBold
            text={t('totalFees')}
            style={{ flex: 1, color: theme.colors.textPrimary }}
          />
          <View style={styles.right}>
            {totalPrimary === null ? (
              <AquaSkeleton.Text width={100} />
            ) : (
              <View style={styles.amounts}>
                <AquaText.body1SemiBold text={totalPrimary} />
                {totalSecondary !== undefined && (
                  <AquaText.body2Medium
                    text={totalSecondary}
                    style={{ color: theme.colors.textSecondary }}
                  />
                )}
              </View>
            )}
            {canExpand &&
              (isExpanded ? (
                <AquaIcon.chevronUp size={18} color={theme.colors.textSecondary} />
              ) : (
                <AquaIcon.chevronDown size={18} color={theme.colors.textSecondary} />
              ))}
          </View>
        </TouchableOpacity>
      )}

      {showRows &&
        rows.map((row, index) => (
          <AquaListItem
            key={row.key}
            title={row.title}
            titleAccessory={
              row.onInfoPress && <AquaIcon.question size={18} color={theme.colors.textPrimary} />
            }
            onTap={row.onInfoPress}
            subtitle={row.subtitle}
            titleTrailing={row.amount}
            titleTrailingColor={row.emphasized ? theme.colors.textPrimary : undefined}
            subtitleTrailing={row.detail || undefined}
            showSeparator={index < rows.length - 1}
          />
        ))}
    </AquaCard.surface>
  );
};

const RECEIPT_COMPONENT_ORDER: readonly SwapFeeKind[] = [
  'service',
  'settlementNetwork',
  'depositNetwork',
];

// No swap fee row on the receipt: the total already carries it and the rate row explains it.
const RECEIPT_PAIR_ROW_ORDER: readonly SwapFeePairRowKey[] = ['network', 'rate'];

export const SwapFeeBreakdownCard: React.FC<SwapFeeBreakdownCardProps> = ({
  breakdown,
  displayUnit,
  currency,
  variant = 'review',
}) => {
  const { t } = useTranslation();
  const { format } = useUtils();
  const { rate, satoshiToFiat, currency: rateCurrency } = useExchangeRate(currency);
  const isReceipt = variant === 'receipt';

  const { pairTotal, pairRows } = useSwapFeePairPresentation(breakdown, displayUnit, {
    compactStablecoin: true,
    leadingAsset: isReceipt ? breakdown.receiveAsset : undefined,
  });

  const totalCrypto = useMemo(
    () =>
      breakdown.total > 0
        ? format.crypto(breakdown.total, breakdown.totalAsset, displayUnit, {
            withTicker: true,
            approx: breakdown.incomplete,
          })
        : '--',
    [breakdown, displayUnit, format],
  );

  const totalFiat = useMemo(
    () =>
      rate && breakdown.total > 0 && breakdown.totalAsset.isBtcLike()
        ? format.fiat(satoshiToFiat(breakdown.total), rateCurrency, {
            approx: breakdown.incomplete,
          })
        : null,
    [breakdown, rate, rateCurrency, satoshiToFiat, format],
  );

  const rows = useMemo((): FeeRow[] => {
    if (pairRows.length > 0) {
      const ordered = isReceipt
        ? RECEIPT_PAIR_ROW_ORDER.flatMap(key => pairRows.filter(row => row.key === key))
        : pairRows;
      return ordered.map(row => ({
        key: row.key,
        title: row.title,
        amount: row.primary,
        detail: row.secondary,
        emphasized: true,
      }));
    }

    const componentTitle = (component: SwapFeeComponent): string =>
      component.kind === 'service'
        ? isReceipt
          ? t('transactionDetailsSideSwapFeeTotal')
          : t('internalSendReviewSideswapServiceFee')
        : component.asset.isBTC()
        ? t('swapReviewBitcoinNetworkFee')
        : t('liquidNetworkFee');

    if (isReceipt) {
      const rateRow: FeeRow[] =
        breakdown.serviceFeeRate === undefined
          ? []
          : [
              {
                key: 'rate',
                title: t('pegFeeRate'),
                // SideSwap takes its flat peg-in fee off the deposit before the percentage.
                subtitle:
                  breakdown.type === SwapType.PEG_IN
                    ? t('pegInFeeRateAppliedAfterFixedFee')
                    : undefined,
                detail: t('swapFeeRatePercent', {
                  percent: format.percent(breakdown.serviceFeeRate * 100),
                }),
              },
            ];
      const ordered = [...breakdown.components].sort(
        (a, b) => RECEIPT_COMPONENT_ORDER.indexOf(a.kind) - RECEIPT_COMPONENT_ORDER.indexOf(b.kind),
      );
      return [
        ...rateRow,
        ...ordered.map(component => ({
          key: component.kind,
          title: componentTitle(component),
          subtitle: component.paidOnTop
            ? t('transactionDetailsFeePaidFromBalance')
            : component.kind === 'service'
            ? t('transactionDetailsFeeDeductedFromAmountReceived')
            : t('transactionDetailsFeeDeductedFromWhatYouReceived'),
          // Same unit as the total above, so the card never mixes sats and BTC.
          detail: format.crypto(component.amount, component.asset, displayUnit, {
            withTicker: true,
          }),
        })),
      ];
    }

    const includedFeeRows: FeeRow[] =
      breakdown.includedFeePercent === undefined
        ? []
        : [
            {
              key: 'includedFee',
              title: t('swapReviewSideShiftServiceFee'),
              subtitle: t('swapReviewFeeDeductedFromPayout'),
              amount: t('swapFeeRatePercent', {
                percent: format.percent(breakdown.includedFeePercent),
              }),
            },
          ];

    const componentRows = breakdown.components.flatMap(component => {
      const row: FeeRow = {
        key: component.kind,
        title: componentTitle(component),
        subtitle: component.paidOnTop
          ? t('swapReviewFeePaidByYou')
          : t('swapReviewFeeDeductedFromPayout'),
        amount: format.crypto(component.amount, component.asset, DisplayUnit.Sats, {
          withTicker: true,
        }),
      };
      if (component.rate === undefined) return [row];
      const rateTitle =
        component.kind === 'settlementNetwork'
          ? t('swapReviewPayoutRate')
          : component.asset.isBTC()
          ? t('swapReviewCurrentBitcoinRate')
          : t('currentLiquidRate');
      return [
        row,
        {
          key: `${component.kind}Rate`,
          title: rateTitle,
          detail: format.feeRate(component.rate),
        },
      ];
    });
    return [...includedFeeRows, ...componentRows];
  }, [pairRows, isReceipt, breakdown, displayUnit, format, t]);

  return (
    <FeeRowsCard
      totalPrimary={pairTotal ? pairTotal.primary : totalFiat ?? '--'}
      totalSecondary={pairTotal ? pairTotal.secondary : totalCrypto}
      rows={rows}
      variant={variant}
    />
  );
};

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    gap: 16,
  },
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  amounts: {
    alignItems: 'flex-end',
    gap: 4,
  },
});
