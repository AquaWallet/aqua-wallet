import React from 'react';
import { View, StyleSheet } from 'react-native';
import { AquaText } from '../../components';
import { useAquaTheme } from '../../theme/theme';
import { useUtils, useTranslation } from '../../services';

interface NativeBuysQuoteTimerProps {
  secondsRemaining: number | null;
}

export const NativeBuysQuoteTimer: React.FC<NativeBuysQuoteTimerProps> = ({ secondsRemaining }) => {
  const { theme } = useAquaTheme();
  const { date } = useUtils();
  const { t } = useTranslation();

  const visible = secondsRemaining !== null && secondsRemaining > 0;

  return (
    <View style={[styles.row, { opacity: visible ? 1 : 0 }]}>
      <AquaText.body2SemiBold
        text={t('nativeBuysNewQuotePrefix')}
        style={{ color: theme.colors.textTertiary }}
      />
      <AquaText.body2SemiBold
        text={visible ? date.countdown(secondsRemaining!) : ''}
        style={{ color: theme.colors.textPrimary }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingBottom: 8,
  },
});
