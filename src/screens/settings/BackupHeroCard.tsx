import React from 'react';
import { StyleSheet } from 'react-native';
import { AquaIcon, HeroCard } from '../../components';
import { BackupHeroCardTwinkleLayer } from './BackupHeroCardTwinkleLayer';

const HEIGHT = 210.64;
const BORDER_RADIUS = 16;

export const BackupHeroCard: React.FC = () => (
  <HeroCard
    background={
      <>
        <AquaIcon.backupHeroGradient />
        <AquaIcon.backupHeroGrid style={StyleSheet.absoluteFill} />
        <BackupHeroCardTwinkleLayer />
      </>
    }
    height={HEIGHT}
    borderRadius={BORDER_RADIUS}
    icon={<AquaIcon.backupWalletIllustration width="100%" height={HEIGHT} />}
  />
);
