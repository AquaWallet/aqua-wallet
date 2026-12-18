import React from 'react';
import { StyleSheet, View } from 'react-native';
import { AquaText } from '../Text/AquaText';
import { useAquaTheme } from '../../theme/theme';
import { AquaPrimitiveColors, withOpacity } from '../../theme/colors';
import { spacing } from '../../theme/spacing';
import { surfaceShadow } from '../../theme/shadow';
import { useTranslation } from '../../services';

interface MarketplaceComingSoonChipProps {
  /** On a color tile: see-through white instead of the list's grey. */
  onColor?: boolean;
}

// A Marketplace-only take on the DS chip.
export const MarketplaceComingSoonChip: React.FC<MarketplaceComingSoonChipProps> = ({
  onColor = false,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();

  return (
    <View
      style={[
        styles.chip,
        // No shadow on color: it would show through the see-through fill.
        onColor
          ? { backgroundColor: withOpacity(AquaPrimitiveColors.white, 0.2) }
          : [surfaceShadow, { backgroundColor: theme.colors.surfaceTertiary }],
      ]}
    >
      <AquaText.caption1SemiBold
        text={t('marketplaceTileComingSoon')}
        color={onColor ? AquaPrimitiveColors.white : theme.colors.textPrimary}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  chip: {
    paddingHorizontal: spacing.s,
    paddingVertical: spacing.xs,
    borderRadius: spacing.m3,
  },
});
