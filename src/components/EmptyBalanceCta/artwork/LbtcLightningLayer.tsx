import React from 'react';
import { AquaPrimitiveColors } from '../../../theme/colors';
import { DriftingGlyphField } from './DriftingGlyphField';

const BOLT =
  'M27.1646 0C24.6494 6.70312 22.1341 13.9219 19.1159 21.1406C19.1159 21.1406 19.1159 22.1719 20.1219 22.1719H40.7469L41.25 23.2031L11.0671 57.75C10.564 57.2344 10.564 56.7187 10.564 56.2031L21.1281 33V30.9375H0V28.875L25.6555 0H27.1646Z';

export const LbtcLightningLayer: React.FC = () => (
  <DriftingGlyphField
    glyph={BOLT}
    gradientId="ctaLightningBolt"
    topColor={AquaPrimitiveColors.bitcoin400}
    bottomColor="#FFF1DF"
    colGap={160}
    band={50}
  />
);
