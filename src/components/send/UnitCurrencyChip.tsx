import React from 'react';
import { TouchableOpacity, View, StyleSheet, ViewStyle } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { surfaceShadow } from '../../theme/shadow';
import { AquaText } from '../Text/AquaText';
import { Asset, getCurrencyInfo, CurrencyCode, DisplayUnit, useUtils } from '../../services';
import { AquaCountryFlag } from '../CountryFlag';

export interface UnitCurrencyChipProps {
  asset: Asset;
  currencyCode?: CurrencyCode;
  /** Ignored for non-BTC assets — the ticker is shown instead. */
  selectedUnit?: DisplayUnit;
  showUnit?: boolean;
  onTap?: () => void;
  style?: ViewStyle;
}

export const UnitCurrencyChip: React.FC<UnitCurrencyChipProps> = ({
  asset,
  currencyCode = CurrencyCode.USD,
  selectedUnit = DisplayUnit.BTC,
  showUnit = true,
  onTap,
  style,
}) => {
  const { theme } = useAquaTheme();
  const { units } = useUtils();

  // Get unit label with proper prefix (e.g., "L-Sats" for Liquid, "Sats" for BTC)
  const unitLabel = units.getAssetUnitLabel(asset, selectedUnit);

  const currencyInfo = getCurrencyInfo(currencyCode);
  const countryIso = currencyInfo.meta.countryCode;

  return (
    <TouchableOpacity
      onPress={onTap}
      activeOpacity={0.7}
      style={[
        styles.container,
        surfaceShadow,
        { backgroundColor: theme.colors.surfacePrimary },
        style,
      ]}
    >
      <View style={styles.content}>
        {showUnit && (
          <>
            <AquaText.body2SemiBold text={unitLabel} style={{ color: theme.colors.textPrimary }} />
            <AquaText.body2 text=" | " style={{ color: theme.colors.surfaceBorderSecondary }} />
          </>
        )}

        <View style={styles.currencyRow}>
          <AquaCountryFlag iso={countryIso} size={16} borderRadius={2} />

          <View style={{ width: 4 }} />

          <AquaText.body2SemiBold text={currencyCode} style={{ color: theme.colors.textPrimary }} />
        </View>
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 16,
    paddingVertical: 4,
    borderRadius: 32,
    alignSelf: 'flex-start',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  currencyRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
