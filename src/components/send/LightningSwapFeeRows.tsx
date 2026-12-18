import React from 'react';
import { StyleSheet, View } from 'react-native';
import {
  Asset,
  AssetId,
  LIQUID_DEFAULT_FEE_RATE,
  useExchangeRate,
  useTranslation,
  useUtils,
  type CurrencyCode,
  type DisplayUnit,
} from '../../services';
import { useAquaTheme } from '../../theme/theme';
import { AquaListItem } from '../ListItem/AquaListItem';

export interface LightningSwapFeeRowsProps {
  /** Everything above the invoice, lockup transaction included; `-` until it is known. */
  totalFee: number | undefined;
  percentageFee: number;
  inputUnit?: DisplayUnit;
  inputCurrency?: CurrencyCode;
}

const LBTC_ASSET = Asset.fromId(AssetId.LBTC);

export const LightningSwapFeeRows: React.FC<LightningSwapFeeRowsProps> = ({
  totalFee,
  percentageFee,
  inputUnit,
  inputCurrency,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const { format } = useUtils();
  const { rate, satoshiToFiat, currency: fiatCurrency } = useExchangeRate(inputCurrency);
  const divider = (
    <View style={[styles.divider, { backgroundColor: theme.colors.surfaceSecondary }]} />
  );

  return (
    <>
      <AquaListItem
        title={t('totalFees')}
        titleTrailing={
          totalFee != null && rate ? format.fiat(satoshiToFiat(totalFee), fiatCurrency) : '-'
        }
        subtitleTrailing={
          totalFee != null
            ? format.crypto(totalFee, LBTC_ASSET, inputUnit, { withTicker: true }, inputCurrency)
            : '-'
        }
      />
      {divider}
      <AquaListItem
        title={t('serviceFee')}
        subtitleTrailing={`${format.percent(percentageFee * 100)}%`}
      />
      {divider}
      <AquaListItem
        title={t('currentLiquidRate')}
        subtitleTrailing={format.feeRate(LIQUID_DEFAULT_FEE_RATE, { approx: true })}
      />
    </>
  );
};

const styles = StyleSheet.create({
  divider: {
    height: 1,
    marginHorizontal: 4,
  },
});
