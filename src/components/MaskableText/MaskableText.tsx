import React from 'react';
import { View, StyleSheet, TextStyle } from 'react-native';
import { AquaTypography } from '../../theme/typography';
import { AquaText } from '../Text/AquaText';
import { AquaIcon } from '../Icon/AquaIcon';
import { useTranslation } from '../../services';

const HIDDEN_GLYPH_COUNT = 4;

export interface MaskableTextProps {
  variant: keyof typeof AquaText;
  text: string;
  visible: boolean;
  color: string;
  style?: TextStyle;
}

export const MaskableText: React.FC<MaskableTextProps> = ({
  variant,
  text,
  visible,
  color,
  style,
}) => {
  const { t } = useTranslation();
  const Line = AquaText[variant];

  if (visible) {
    return <Line text={text} style={{ color, ...style }} />;
  }

  const { fontSize, letterSpacing } = AquaTypography[variant];
  // Android drops a View nested in a Text to the baseline, so a zero-width Text sets the line height.
  return (
    <View
      style={styles.maskLine}
      accessible
      accessibilityLabel={t('balanceHiddenAccessibilityLabel')}
    >
      <Line text={'\u200B'} accessible={false} />
      <View style={styles.mask}>
        {Array.from({ length: HIDDEN_GLYPH_COUNT }, (_, index) => (
          <View key={index} style={{ marginRight: letterSpacing }}>
            <AquaIcon.hiddenBalanceAsterisk size={fontSize} color={color} />
          </View>
        ))}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  maskLine: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  mask: {
    flexDirection: 'row',
    opacity: 0.5,
  },
});
