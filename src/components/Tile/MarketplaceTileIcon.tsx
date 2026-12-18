import React from 'react';

export type MarketplaceTileIconSource =
  | {
      // Plugin icons take an optional color (see AquaPluginTile), AquaIcon glyphs a required one.
      icon:
        | React.ComponentType<{ size: number; color: string }>
        | React.ComponentType<{ size: number; color?: string }>;
      isLogo?: false;
    }
  | {
      icon: React.ComponentType<{ size: number }>;
      isLogo: true;
      /** The logo's main color: the tile shades its icon background until the logo reaches 3:1. */
      logoColor: string;
    };

interface MarketplaceTileIconProps {
  source: MarketplaceTileIconSource;
  size: number;
  glyphColor: string;
}

/** A partner logo keeps its own colors; a glyph is tinted `glyphColor`. */
export const MarketplaceTileIcon: React.FC<MarketplaceTileIconProps> = ({
  source,
  size,
  glyphColor,
}) =>
  source.isLogo ? <source.icon size={size} /> : <source.icon size={size} color={glyphColor} />;
