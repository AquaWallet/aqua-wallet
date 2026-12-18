import type { AnimationObject } from 'lottie-react-native';

import type { Asset } from '../../services';

import {
  swapBtcToLbtc,
  swapLbtcToBtc,
  swapLbtcToUsdt,
  swapUsdtToLbtc,
} from '../../assets/animations';
import { getGenericSwapAnimation } from './genericSwapAnimation';

export interface SwapProcessingAnimationSpec {
  animation: AnimationObject;
  withLogo: boolean;
}

export const swapAnimationDurationMs = (animation: AnimationObject): number =>
  Math.ceil(((animation.op - animation.ip) / animation.fr) * 1000);

const pairAnimation = (from: Asset, to: Asset): AnimationObject | null => {
  if (from.isBTC() && to.isLBTC()) return swapBtcToLbtc();
  if (from.isLBTC() && to.isBTC()) return swapLbtcToBtc();
  if (from.isLBTC() && to.isUsdtLiquid()) return swapLbtcToUsdt();
  if (from.isUsdtLiquid() && to.isLBTC()) return swapUsdtToLbtc();
  return null;
};

export function getSwapProcessingAnimation(from: Asset, to: Asset): SwapProcessingAnimationSpec {
  const animation = pairAnimation(from, to);
  return animation
    ? { animation, withLogo: false }
    : { animation: getGenericSwapAnimation(from, to), withLogo: true };
}
