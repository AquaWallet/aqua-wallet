import React from 'react';
import { AquaGlowGradient, AquaGlowPalette } from '../../Gradient/AquaGlowGradient';

export type StablecoinArtworkVariant = 'usdt' | 'depix';

const VARIANT_PALETTES: Record<StablecoinArtworkVariant, AquaGlowPalette> = {
  usdt: {
    base: { colors: ['#1EBAB6', '#06978F'] },
    glows: [{ color: '#D3EFEE', cx: '52%', cy: '8%', r: '75%', opacity: 0.9 }],
  },
  depix: {
    base: { colors: ['#70CECB', '#32BEA6'] },
    glows: [{ color: '#CCF7F1', cx: '52%', cy: '8%', r: '75%', opacity: 0.9 }],
  },
};

interface StablecoinCardBackgroundProps {
  variant: StablecoinArtworkVariant;
}

export const StablecoinCardBackground: React.FC<StablecoinCardBackgroundProps> = ({ variant }) => (
  <AquaGlowGradient palette={VARIANT_PALETTES[variant]} />
);
