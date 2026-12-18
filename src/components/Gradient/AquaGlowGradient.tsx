import React from 'react';
import { StyleSheet, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { withOpacity } from '../../theme/colors';

export interface AquaGlowSpot {
  color: string;
  cx: string;
  cy: string;
  r: string;
  opacity: number;
  /** `soft` fades like a blurred shape (a Figma blur), instead of a straight linear falloff. */
  falloff?: 'linear' | 'soft';
}

export interface AquaGlowPalette {
  base: {
    colors: string[];
    locations?: number[];
    start?: { x: number; y: number };
    end?: { x: number; y: number };
  };
  glows?: AquaGlowSpot[];
}

const glowStops = ({ opacity, falloff }: AquaGlowSpot) =>
  falloff === 'soft'
    ? [
        { offset: '0%', opacity },
        { offset: '45%', opacity: opacity * 0.6 },
        { offset: '100%', opacity: 0 },
      ]
    : [
        { offset: '0%', opacity },
        { offset: '100%', opacity: 0 },
      ];

const radialGlow = (glow: AquaGlowSpot) => {
  const stops = glowStops(glow)
    .map(stop => `${withOpacity(glow.color, stop.opacity)} ${stop.offset}`)
    .join(', ');
  return `radial-gradient(ellipse ${glow.r} ${glow.r} at ${glow.cx} ${glow.cy}, ${stops})`;
};

// Always explicit: Android's gradient view keeps its last `locations` when the prop goes away and
// then skips the redraw if the color count differs, leaving the previous palette's base on screen.
const baseLocations = ({ colors, locations }: AquaGlowPalette['base']) =>
  locations ?? colors.map((_, i) => i / (colors.length - 1));

interface AquaGlowGradientProps {
  palette: AquaGlowPalette;
}

export const AquaGlowGradient: React.FC<AquaGlowGradientProps> = ({ palette }) => {
  const { base, glows = [] } = palette;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <LinearGradient
        colors={base.colors}
        locations={baseLocations(base)}
        start={base.start}
        end={base.end}
        style={StyleSheet.absoluteFill}
      />
      {glows.length > 0 && (
        // Its own layer, so an ancestor's opacity fades the glows as one image instead of each
        // gradient layer, which brightens where they overlap.
        <View
          renderToHardwareTextureAndroid
          style={[
            StyleSheet.absoluteFill,
            // The first background layer paints on top, so the last glow goes first.
            { experimental_backgroundImage: [...glows].reverse().map(radialGlow).join(', ') },
          ]}
        />
      )}
    </View>
  );
};
