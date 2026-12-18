import React from 'react';
import { AquaPrimitiveColors } from '../../../theme/colors';
import { DriftingGlyphField } from './DriftingGlyphField';
import type { StablecoinArtworkVariant } from './StablecoinCardBackground';

const ARROW =
  'M38.2565 13.7441C39.1758 14.6634 39.1758 15.889 38.2565 16.8083L20.4846 34.5802L36.7245 34.5802C37.9501 34.5802 38.8693 35.4994 38.8693 36.7251C38.8693 37.9507 37.9501 38.87 36.7245 38.87L15.2756 38.87C14.9691 38.87 14.6627 38.87 14.5095 38.7168C14.2031 38.7168 13.8967 38.4104 13.7435 38.2572C13.5903 38.104 13.2839 37.7975 13.2839 37.4911C13.1307 37.3379 13.1307 37.0315 13.1307 36.7251L13.1307 15.2762C13.1307 14.0505 14.0499 13.1313 15.2755 13.1313C16.5012 13.1313 17.4204 14.0505 17.4204 15.2762L17.4204 31.5161L35.1924 13.7441C36.1116 12.8249 37.3373 12.8249 38.2565 13.7441Z';

const VARIANT_COLORS: Record<StablecoinArtworkVariant, { top: string; bottom: string }> = {
  usdt: { top: '#72E3E3', bottom: AquaPrimitiveColors.tether500 },
  depix: { top: '#74E0D0', bottom: '#20B6A0' },
};

interface StablecoinArrowsLayerProps {
  variant: StablecoinArtworkVariant;
}

export const StablecoinArrowsLayer: React.FC<StablecoinArrowsLayerProps> = ({ variant }) => {
  const { top, bottom } = VARIANT_COLORS[variant];

  return (
    <DriftingGlyphField
      glyph={ARROW}
      gradientId={`ctaStablecoinArrow_${variant}`}
      topColor={top}
      bottomColor={bottom}
      colGap={158}
      band={52}
    />
  );
};
