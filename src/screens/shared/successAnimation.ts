import type { AnimationObject } from 'lottie-react-native';

import { AssetId, type Asset } from '../../services';

import {
  lightningCombined,
  waveBitcoin,
  waveDepix,
  waveEurx,
  waveL2Bitcoin,
  waveLiquidUsdt,
  waveMexas,
  waveUnknown,
  waveUsdt,
} from '../../assets/animations';

export const SUCCESS_ANIMATION_FPS = 29.97;

export interface SuccessAnimation {
  source: AnimationObject;
  totalFrames: number;
  loopStartFrame: number;
  logoFadeInFrame: number;
  copyTopY?: number;
}

const LIGHTNING_COPY_TOP_Y = 471.5;

const lightning = (): SuccessAnimation => ({
  source: lightningCombined(),
  totalFrames: 251,
  loopStartFrame: 84,
  logoFadeInFrame: 38,
  copyTopY: LIGHTNING_COPY_TOP_Y,
});

export function coverY(
  source: AnimationObject,
  y: number,
  view: { width: number; height: number },
): number {
  const scale = Math.max(view.width / source.w, view.height / source.h);
  return (view.height - source.h * scale) / 2 + y * scale;
}

const wave = (source: AnimationObject): SuccessAnimation => ({
  source,
  totalFrames: 250,
  loopStartFrame: 100,
  logoFadeInFrame: 65,
});

const anchoredWave = (source: AnimationObject): SuccessAnimation => ({
  ...wave(source),
  copyTopY: LIGHTNING_COPY_TOP_Y,
});

const liquidWave = (): SuccessAnimation => ({
  ...anchoredWave(waveL2Bitcoin()),
  totalFrames: 307,
  loopStartFrame: 142,
  logoFadeInFrame: 104,
});

export function getSuccessAnimation(asset: Asset): SuccessAnimation | null {
  if (asset.isLightning()) return lightning();
  if (asset.isBTC()) return anchoredWave(waveBitcoin());
  if (asset.isLBTC()) return liquidWave();
  if (asset.isAltUsdt()) return anchoredWave(waveUsdt());
  if (asset.isAnyUsdt()) return anchoredWave(waveLiquidUsdt());
  if (asset.id === AssetId.DEPIX) return wave(waveDepix());
  if (asset.id === AssetId.MEXAS) return wave(waveMexas());
  if (asset.id === AssetId.EURX) return wave(waveEurx());
  if (asset.isUnknown()) return wave(waveUnknown());
  return null;
}
