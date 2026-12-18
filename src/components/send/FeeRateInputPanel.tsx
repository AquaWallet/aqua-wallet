import React from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { APPROX_GLYPH, FEE_RATE_UNIT, useTranslation, useUtils } from '../../services';
import { useAquaTheme } from '../../theme/theme';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../utils/fontScale';
import { AquaText } from '../Text/AquaText';
import { AquaNumpad } from './AquaNumpad';
import type { NumpadKey } from '../../types/numpad';

export interface FeeRateInputPanelProps {
  feeRateInput: string;
  fiatFeeDisplay: string;
  isBelowMinimum: boolean;
  minFeeRate: number;
  onKeyPress: (key: NumpadKey) => void;
}

export const FeeRateInputPanel: React.FC<FeeRateInputPanelProps> = ({
  feeRateInput,
  fiatFeeDisplay,
  isBelowMinimum,
  minFeeRate,
  onKeyPress,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const { format } = useUtils();

  return (
    <>
      <View style={styles.inputSection}>
        <View style={styles.feeInputRow}>
          <TextInput
            style={[styles.feeInput, { color: theme.colors.textPrimary }]}
            value={feeRateInput || '0'}
            editable={false}
            pointerEvents="none"
            maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
          />
          <AquaText.h3SemiBold
            text={` ${FEE_RATE_UNIT}`}
            style={{ color: theme.colors.textTertiary }}
          />
        </View>

        <AquaText.body1Medium
          text={fiatFeeDisplay || `${APPROX_GLYPH} --`}
          style={{ color: theme.colors.textSecondary, marginTop: 4 }}
        />
      </View>

      <View style={styles.minimumFeeRow}>
        <AquaText.body2SemiBold
          text={t('min')}
          style={{
            color: isBelowMinimum ? theme.colors.accentDanger : theme.colors.textTertiary,
          }}
        />
        <AquaText.body2SemiBold
          text={format.feeRate(Math.ceil(minFeeRate))}
          style={{
            color: isBelowMinimum ? theme.colors.accentDanger : theme.colors.textPrimary,
            marginLeft: 4,
          }}
        />
      </View>

      <View style={styles.numpadContainer}>
        <AquaNumpad onKeyPress={onKeyPress} decimalAllowed={false} />
      </View>
    </>
  );
};

const styles = StyleSheet.create({
  inputSection: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  feeInputRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
  },
  feeInput: {
    fontSize: 30,
    fontFamily: 'Inter-SemiBold',
    fontWeight: '600',
    textAlign: 'center',
    minWidth: 60,
    padding: 0,
    margin: 0,
  },
  minimumFeeRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  numpadContainer: {
    paddingHorizontal: 0,
  },
});
