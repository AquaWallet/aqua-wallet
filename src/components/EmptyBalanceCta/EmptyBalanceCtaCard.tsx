import React from 'react';
import { PixelRatio, StyleSheet, View } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';
import { useTranslation } from '../../services';
import { AquaText } from '../Text/AquaText';
import { AquaButton } from '../Button/AquaButton';
import { EmptyBalanceCtaArtwork } from './artwork/EmptyBalanceCtaArtwork';
import type { EmptyBalanceCtaCardConfig } from './ctaConfig';

interface EmptyBalanceCtaCardProps {
  config: EmptyBalanceCtaCardConfig;
  isActive: boolean;
  onPress: () => void;
  artworkHeight?: number;
  copyMinHeight: number;
  onCopyHeightChange?: (height: number) => void;
}

export const EmptyBalanceCtaCard: React.FC<EmptyBalanceCtaCardProps> = ({
  config,
  isActive,
  onPress,
  artworkHeight,
  copyMinHeight,
  onCopyHeightChange,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();

  return (
    <View style={styles.card}>
      <EmptyBalanceCtaArtwork
        artworkVariant={config.artworkVariant}
        isActive={isActive}
        height={artworkHeight}
      />

      <View
        style={[styles.copy, { minHeight: copyMinHeight }]}
        onLayout={e => onCopyHeightChange?.(e.nativeEvent.layout.height)}
      >
        <AquaText.subtitleSemiBold
          text={t(config.titleKey)}
          style={{ ...styles.centerText, color: theme.colors.textPrimary }}
        />
        <AquaText.body1
          text={t(config.descriptionKey)}
          height={DESCRIPTION_LINE_HEIGHT}
          maxLines={DESCRIPTION_MAX_LINES}
          style={{ ...styles.centerText, color: theme.colors.textSecondary }}
        />
      </View>

      <View style={styles.button}>
        <AquaButton.primary
          text={t(config.buttonLabelKey)}
          onPress={onPress}
          style={styles.buttonInner}
        />
      </View>
    </View>
  );
};

const TITLE_LINE_HEIGHT = 22;
const DESCRIPTION_LINE_HEIGHT = 22.4;
const DESCRIPTION_MAX_LINES = 4;
const BUTTON_HEIGHT = 56;

const ceilToPixel = (dp: number) => Math.ceil(dp * PixelRatio.get()) / PixelRatio.get();

export const getMaxCopyHeightEstimate = () => {
  const fontScale = PixelRatio.getFontScale();
  return (
    ceilToPixel(TITLE_LINE_HEIGHT * fontScale) +
    spacing.s +
    DESCRIPTION_MAX_LINES * ceilToPixel(DESCRIPTION_LINE_HEIGHT * fontScale)
  );
};

export const getCtaCardChromeHeight = (copyHeight: number) =>
  spacing.m1 + copyHeight + spacing.m2 + BUTTON_HEIGHT;

const styles = StyleSheet.create({
  card: {
    width: '100%',
  },
  copy: {
    marginTop: spacing.m1,
    justifyContent: 'flex-start',
    gap: spacing.s,
  },
  centerText: {
    textAlign: 'center',
    includeFontPadding: false,
  },
  button: {
    marginTop: spacing.m2,
  },
  buttonInner: {
    width: '100%',
  },
});
