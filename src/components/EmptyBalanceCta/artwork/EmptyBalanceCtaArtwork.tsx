import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { AquaIcon } from '../../Icon/AquaIcon';
import type { CtaArtworkVariant } from '../ctaConfig';
import { CtaArtworkFrame, CTA_ARTWORK_HEIGHT } from './CtaArtworkFrame';
import { DotsLayer } from './DotsLayer';
import { ArrowsLayer } from './ArrowsLayer';
import { SaylorGlowLayer } from './SaylorGlowLayer';
import { LbtcCardBackground } from './LbtcCardBackground';
import { LbtcLightningLayer } from './LbtcLightningLayer';
import { LbtcLightningBadge } from './LbtcLightningBadge';
import { LbtcSwapAnimation } from './LbtcSwapAnimation';
import { StablecoinCardBackground } from './StablecoinCardBackground';
import { StablecoinGridLayer } from './StablecoinGridLayer';
import { StablecoinArrowsLayer } from './StablecoinArrowsLayer';
import { UsdtSwapAnimation } from './UsdtSwapAnimation';
import { DepixSwapAnimation } from './DepixSwapAnimation';
import { AquaAssetIcon } from '../../Icon/AquaAssetIcon';
import { Asset, AssetId } from '../../../services';

const COIN_SIZE = 80;
const DROP_ICON_SIZE = 88;
const DEPIX_COIN_SIZE = 102;
const LBTC = Asset.fromId(AssetId.LBTC);
const USDT = Asset.fromId(AssetId.USDT_LIQUID);
const DEPIX = Asset.fromId(AssetId.DEPIX);
const PORTRAIT_WIDTH = 203;
const PORTRAIT_HEIGHT = 200;

// eslint-disable-next-line @typescript-eslint/no-require-imports
const SAYLOR_PORTRAIT = require('../../../assets/cta/btc-cta-saylor.png');

interface EmptyBalanceCtaArtworkProps {
  artworkVariant: CtaArtworkVariant;
  isActive: boolean;
  height?: number;
}

const CenterCoin: React.FC = () => <AquaIcon.bitcoinCoin size={COIN_SIZE} />;

const SaylorPortrait: React.FC<{ frameHeight: number }> = ({ frameHeight }) => {
  const height = Math.min(PORTRAIT_HEIGHT, frameHeight);
  return (
    <Image
      source={SAYLOR_PORTRAIT}
      style={{ height, width: (PORTRAIT_WIDTH / PORTRAIT_HEIGHT) * height }}
      resizeMode="contain"
    />
  );
};

const UsdtDrop: React.FC = () => <AquaAssetIcon asset={USDT} size={DROP_ICON_SIZE} />;

const DepixCoin: React.FC = () => <AquaAssetIcon asset={DEPIX} size={DEPIX_COIN_SIZE} />;

export const EmptyBalanceCtaArtwork: React.FC<EmptyBalanceCtaArtworkProps> = ({
  artworkVariant,
  isActive,
  height = CTA_ARTWORK_HEIGHT,
}) => {
  switch (artworkVariant) {
    case 'btcArrows':
      return (
        <CtaArtworkFrame height={height}>
          <ArrowsLayer />
          <View style={styles.center}>
            <CenterCoin />
          </View>
        </CtaArtworkFrame>
      );
    case 'btcSaylor':
      return (
        <CtaArtworkFrame height={height} showDefaultBackground={false}>
          <SaylorGlowLayer />
          <View style={styles.center}>
            <SaylorPortrait frameHeight={height} />
          </View>
        </CtaArtworkFrame>
      );
    case 'lbtcAbout':
      return (
        <CtaArtworkFrame height={height} showDefaultBackground={false}>
          <LbtcCardBackground variant="about" />
          <View style={styles.center}>
            <AquaAssetIcon asset={LBTC} size={DROP_ICON_SIZE} />
          </View>
        </CtaArtworkFrame>
      );
    case 'lbtcLightning':
      return (
        <CtaArtworkFrame height={height}>
          <LbtcLightningLayer />
          <View style={styles.center}>
            <LbtcLightningBadge />
          </View>
        </CtaArtworkFrame>
      );
    case 'lbtcAskFriend':
      return (
        <CtaArtworkFrame height={height} showDefaultBackground={false}>
          <LbtcCardBackground variant="waves" />
          <View style={styles.center}>
            <AquaAssetIcon asset={LBTC} size={COIN_SIZE} />
          </View>
        </CtaArtworkFrame>
      );
    case 'lbtcSwap':
      return (
        <CtaArtworkFrame height={height} showDefaultBackground={false}>
          <LbtcCardBackground variant="waves" />
          <View style={styles.center}>
            <LbtcSwapAnimation isActive={isActive} />
          </View>
        </CtaArtworkFrame>
      );
    case 'usdtAbout':
      return (
        <CtaArtworkFrame height={height} showDefaultBackground={false}>
          <StablecoinCardBackground variant="usdt" />
          <StablecoinGridLayer isActive={isActive} />
          <View style={styles.center}>
            <UsdtDrop />
          </View>
        </CtaArtworkFrame>
      );
    case 'usdtAskFriend':
      return (
        <CtaArtworkFrame height={height} showDefaultBackground={false}>
          <StablecoinCardBackground variant="usdt" />
          <StablecoinArrowsLayer variant="usdt" />
          <View style={styles.center}>
            <UsdtDrop />
          </View>
        </CtaArtworkFrame>
      );
    case 'usdtSwap':
      return (
        <CtaArtworkFrame height={height} showDefaultBackground={false}>
          <StablecoinCardBackground variant="usdt" />
          <StablecoinGridLayer isActive={isActive} />
          <View style={styles.center}>
            <UsdtSwapAnimation isActive={isActive} />
          </View>
        </CtaArtworkFrame>
      );
    case 'depixAbout':
      return (
        <CtaArtworkFrame height={height} showDefaultBackground={false}>
          <StablecoinCardBackground variant="depix" />
          <StablecoinGridLayer isActive={isActive} />
          <View style={styles.center}>
            <DepixCoin />
          </View>
        </CtaArtworkFrame>
      );
    case 'depixAskFriend':
      return (
        <CtaArtworkFrame height={height} showDefaultBackground={false}>
          <StablecoinCardBackground variant="depix" />
          <StablecoinArrowsLayer variant="depix" />
          <View style={styles.center}>
            <DepixCoin />
          </View>
        </CtaArtworkFrame>
      );
    case 'depixSwap':
      return (
        <CtaArtworkFrame height={height} showDefaultBackground={false}>
          <LbtcCardBackground variant="waves" />
          <View style={styles.center}>
            <DepixSwapAnimation isActive={isActive} />
          </View>
        </CtaArtworkFrame>
      );
    case 'btcDots':
    default:
      return (
        <CtaArtworkFrame height={height}>
          <DotsLayer />
          <View style={styles.center}>
            <CenterCoin />
          </View>
        </CtaArtworkFrame>
      );
  }
};

const styles = StyleSheet.create({
  center: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
