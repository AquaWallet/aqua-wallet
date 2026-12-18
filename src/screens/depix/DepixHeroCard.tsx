import React from 'react';
import { AquaIcon, HeroCard } from '../../components';
import { AquaPrimitiveColors } from '../../theme/colors';

const HEIGHT = 200;
const BORDER_RADIUS = 16;

export const DepixHeroCard: React.FC = () => (
  <HeroCard
    gradientHighlight={AquaPrimitiveColors.depix400}
    gradientBase={AquaPrimitiveColors.depix500}
    height={HEIGHT}
    borderRadius={BORDER_RADIUS}
    icon={<AquaIcon.depixTile size={64} />}
  />
);
