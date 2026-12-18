import type { AnimationObject } from 'lottie-react-native';

import { AssetId, type Asset } from '../../services';
import {
  swapCoinIcons,
  swapGeneric,
  type SwapCoinIcon,
  type SwapCoinIconName,
} from '../../assets/animations';

interface LottieLayer {
  nm: string;
  shapes?: LottieShape[];
}

interface LottieShape {
  ty: string;
  it?: LottieShape[];
  p?: { k: [number, number] };
}

// Matches the coins in the pair animations.
const COIN_ICON_SIZE = 80;

// As in the pair animations: send rides `coin_a` (fades out at the end), receive rides `coin_b`.
// `_top`/`_bot` are the same coin above/below the other one; opacity switches between them.
const SEND_COIN_LAYERS = ['coin_a_top', 'coin_a_bot'];
const RECEIVE_COIN_LAYERS = ['coin_b_top', 'coin_b_bot'];
const GLYPH_LAYER_SUFFIX = '_glyph';

const UNKNOWN_COIN_ICON: SwapCoinIconName = 'asset_unknown';

const COIN_ICON_BY_ASSET: Partial<Record<AssetId, SwapCoinIconName>> = {
  [AssetId.BTC]: 'bitcoin',
  [AssetId.LBTC]: 'liquid_bitcoin',
  [AssetId.USDT_LIQUID]: 'usdt_liquid',
  [AssetId.DEPIX]: 'depix',
  [AssetId.EURX]: 'eurx',
  [AssetId.MEXAS]: 'mexas',
};

const coinIconName = (asset: Asset): SwapCoinIconName =>
  COIN_ICON_BY_ASSET[asset.id] ?? UNKNOWN_COIN_ICON;

function findEllipseCenter(shapes: LottieShape[]): [number, number] | null {
  for (const shape of shapes) {
    if (shape.ty === 'el' && shape.p) return shape.p.k;
    const nested = shape.it && findEllipseCenter(shape.it);
    if (nested) return nested;
  }
  return null;
}

function placeIcon(icon: SwapCoinIcon, center: [number, number]) {
  const [minX, minY, width, height] = icon.viewBox;
  const scale = (COIN_ICON_SIZE / Math.max(width, height)) * 100;
  return {
    ty: 'gr',
    nm: 'coin_icon',
    it: [
      ...icon.shapes,
      {
        ty: 'tr',
        a: { a: 0, k: [minX + width / 2, minY + height / 2] },
        p: { a: 0, k: center },
        s: { a: 0, k: [scale, scale] },
        r: { a: 0, k: 0 },
        o: { a: 0, k: 100 },
        sk: { a: 0, k: 0 },
        sa: { a: 0, k: 0 },
      },
    ],
  };
}

function buildGenericSwapAnimation(
  base: AnimationObject,
  sendIcon: SwapCoinIcon,
  receiveIcon: SwapCoinIcon,
): AnimationObject {
  const iconByLayer = new Map<string, SwapCoinIcon>([
    ...SEND_COIN_LAYERS.map(name => [name, sendIcon] as const),
    ...RECEIVE_COIN_LAYERS.map(name => [name, receiveIcon] as const),
  ]);
  const glyphLayers = new Set([...iconByLayer.keys()].map(name => name + GLYPH_LAYER_SUFFIX));
  const layers = base.layers as LottieLayer[];
  const layerNames = new Set(layers.map(layer => layer.nm));
  for (const name of [...iconByLayer.keys(), ...glyphLayers]) {
    if (!layerNames.has(name)) throw new Error(`Generic swap animation has no layer ${name}`);
  }

  return {
    ...base,
    layers: layers
      .filter(layer => !glyphLayers.has(layer.nm))
      .map(layer => {
        const icon = iconByLayer.get(layer.nm);
        if (!icon) return layer;
        const center = findEllipseCenter(layer.shapes ?? []);
        if (!center) throw new Error(`Generic swap layer ${layer.nm} has no coin ellipse`);
        return { ...layer, shapes: [placeIcon(icon, center)] };
      }),
  };
}

// Resolved on every SwapReviewScreen render.
const cache = new Map<string, AnimationObject>();

export function getGenericSwapAnimation(from: Asset, to: Asset): AnimationObject {
  const send = coinIconName(from);
  const receive = coinIconName(to);
  const key = `${send}>${receive}`;
  let animation = cache.get(key);
  if (!animation) {
    const { icons } = swapCoinIcons();
    animation = buildGenericSwapAnimation(swapGeneric(), icons[send], icons[receive]);
    cache.set(key, animation);
  }
  return animation;
}
