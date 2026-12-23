import React from 'react';
import { View, TouchableOpacity, StyleSheet, ViewStyle } from 'react-native';
import { AquaText } from '../Text/AquaText';
import { useAquaTheme } from '../../theme/theme';
import { AquaPrimitiveColors, withOpacity } from '../../theme/colors';
import { spacing } from '../../theme/spacing';
import { MarketplaceTileIcon, MarketplaceTileIconSource } from './MarketplaceTileIcon';
import { MarketplaceComingSoonChip } from './MarketplaceComingSoonChip';
import { PopOnTap } from '../Animated/PopOnTap';

export const MARKETPLACE_TILE_HEIGHT = 178;
const SUBTITLE_LINE_HEIGHT = 15;
const SUBTITLE_LINES = 2;
const ON_COLOR_ICON = { size: 24, padding: 4, border: 0 };
const SURFACE_ICON = { size: 18, padding: 11, border: 1 };

/** `onColor` is for a dark `background`: white content, see-through icon circle, no shadow. */
export type MarketplaceTileTone = 'surface' | 'onColor';

export type MarketplaceTileProps = MarketplaceTileIconSource & {
  title: string;
  subtitle: string;
  tone?: MarketplaceTileTone;
  background?: React.ReactNode;
  /** Flat circle behind a partner logo on an `onColor` tile, in place of the see-through one. */
  logoCircleColor?: string;
  isEnabled?: boolean;
  isComingSoon?: boolean;
  onTap?: () => void;
  style?: ViewStyle;
};

export const MarketplaceTile: React.FC<MarketplaceTileProps> = ({
  title,
  subtitle,
  tone = 'surface',
  background,
  logoCircleColor,
  isEnabled = true,
  isComingSoon = false,
  onTap,
  style,
  ...iconSource
}) => {
  const { theme } = useAquaTheme();
  const isTappable = isEnabled && !isComingSoon;
  const onColor = tone === 'onColor';
  const titleColor = onColor ? AquaPrimitiveColors.white : theme.colors.textPrimary;
  const secondaryColor = onColor ? AquaPrimitiveColors.white : theme.colors.textSecondary;

  const icon = onColor ? ON_COLOR_ICON : SURFACE_ICON;
  const iconBoxSize = icon.size + 2 * (icon.padding + icon.border);

  const iconContainerStyle: ViewStyle = onColor
    ? {
        padding: icon.padding,
        backgroundColor: logoCircleColor ?? withOpacity(AquaPrimitiveColors.black, 0.2),
      }
    : {
        padding: icon.padding,
        backgroundColor: theme.colors.surfaceSecondary,
        borderWidth: icon.border,
        borderColor: theme.colors.surfaceBorderSecondary,
      };

  const tile = (
    <TouchableOpacity
      style={[
        styles.container,
        { backgroundColor: theme.colors.surfacePrimary, opacity: isEnabled ? 1 : 0.5 },
        !onColor && theme.boxShadow,
        style,
      ]}
      onPress={onTap}
      disabled={!isTappable}
      activeOpacity={0.8}
    >
      {background}
      <View style={[styles.iconContainer, iconContainerStyle]}>
        <MarketplaceTileIcon source={iconSource} size={icon.size} glyphColor={secondaryColor} />
      </View>
      <View style={styles.textContainer}>
        <AquaText.body1SemiBold text={title} color={titleColor} maxLines={1} />
        {/* Always two lines tall so titles line up across tiles whatever the subtitle length */}
        <AquaText.caption1Medium
          text={subtitle}
          color={secondaryColor}
          maxLines={SUBTITLE_LINES}
          style={styles.subtitle}
        />
      </View>
    </TouchableOpacity>
  );

  if (!isComingSoon) {
    return tile;
  }

  // The chip lies over the tile, on the icon row. The empty box stands in for the icon circle,
  // so on a narrow tile the chip moves into the right padding instead of onto the circle.
  return (
    <PopOnTap disabled={!isEnabled}>
      {tile}
      <View pointerEvents="none" style={styles.chipOverlay}>
        <View style={{ width: iconBoxSize, height: iconBoxSize }} />
        <MarketplaceComingSoonChip onColor={onColor} />
      </View>
    </PopOnTap>
  );
};

const styles = StyleSheet.create({
  container: {
    height: MARKETPLACE_TILE_HEIGHT,
    borderRadius: spacing.s,
    padding: spacing.m1,
    overflow: 'hidden',
    justifyContent: 'space-between',
  },
  iconContainer: {
    borderRadius: 100,
    alignSelf: 'flex-start',
  },
  chipOverlay: {
    position: 'absolute',
    top: spacing.m1,
    left: spacing.m1,
    right: spacing.m1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  textContainer: {
    gap: spacing.s,
  },
  subtitle: {
    minHeight: SUBTITLE_LINE_HEIGHT * SUBTITLE_LINES,
  },
});
