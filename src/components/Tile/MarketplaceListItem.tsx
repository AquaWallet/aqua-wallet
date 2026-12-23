import React from 'react';
import { StyleSheet, View } from 'react-native';
import { AquaListItem } from '../ListItem/AquaListItem';
import { AquaIcon } from '../Icon/AquaIcon';
import { useAquaTheme } from '../../theme/theme';
import { AquaPrimitiveColors, fadeColor } from '../../theme/colors';
import { spacing } from '../../theme/spacing';
import { MarketplaceTileIcon, MarketplaceTileIconSource } from './MarketplaceTileIcon';
import { MarketplaceComingSoonChip } from './MarketplaceComingSoonChip';
import { PopOnTap } from '../Animated/PopOnTap';

const ICON_TILE_SIZE = 40;
const ICON_SIZE = 18;
const DIMMED_OPACITY = 0.5;

export type MarketplaceListItemProps = MarketplaceTileIconSource & {
  title: string;
  subtitle: string;
  background?: React.ReactNode;
  isEnabled?: boolean;
  isComingSoon?: boolean;
  onTap?: () => void;
  showSeparator?: boolean;
};

export const MarketplaceListItem: React.FC<MarketplaceListItemProps> = ({
  title,
  subtitle,
  background,
  isEnabled = true,
  isComingSoon = false,
  onTap,
  showSeparator,
  ...iconSource
}) => {
  const { theme } = useAquaTheme();
  const isTappable = isEnabled && !isComingSoon;
  const dim = (color: string) => (isEnabled ? color : fadeColor(color, DIMMED_OPACITY));

  const item = (
    <AquaListItem
      title={title}
      titleColor={dim(theme.colors.textPrimary)}
      subtitleColor={dim(theme.colors.textSecondary)}
      titleAccessory={isComingSoon ? <MarketplaceComingSoonChip /> : undefined}
      subtitle={subtitle}
      iconLeading={
        <View style={[styles.iconTile, !isEnabled && styles.dimmed]}>
          {background}
          <MarketplaceTileIcon
            source={iconSource}
            size={ICON_SIZE}
            glyphColor={AquaPrimitiveColors.white}
          />
        </View>
      }
      iconTrailing={<AquaIcon.chevronForward size={18} color={dim(theme.colors.textSecondary)} />}
      onTap={isTappable ? onTap : undefined}
      showSeparator={showSeparator}
    />
  );

  return isComingSoon ? <PopOnTap disabled={!isEnabled}>{item}</PopOnTap> : item;
};

const styles = StyleSheet.create({
  iconTile: {
    width: ICON_TILE_SIZE,
    height: ICON_TILE_SIZE,
    borderRadius: spacing.s,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dimmed: {
    opacity: DIMMED_OPACITY,
  },
});
