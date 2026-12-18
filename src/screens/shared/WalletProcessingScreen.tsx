import React, {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Animated, Easing, View, StyleSheet, StatusBar, useWindowDimensions } from 'react-native';
import LottieView, { type AnimationObject } from 'lottie-react-native';
import { AquaPrimitiveColors } from '../../theme/colors';
import { useTranslation } from '../../services';
import { useBlockBackButton, useNavigationBarColor } from '../../hooks';
import { DolphinProcessing } from './DolphinProcessing';
import { RippleProcessing } from './RippleProcessing';
import { LOADING_DOT_COUNT, LOADING_DOT_STEP_MS } from './LoadingTitle';
import { createWallet, deleteWallet, restoreWallet } from '../../assets/animations';

export enum WalletProcessType {
  CREATE = 'create',
  RESTORE = 'restore',
  SWITCH = 'switch',
  DELETE = 'delete',
  MIGRATE = 'migrate',
}

export interface WaterFillHandle {
  finish: () => Promise<void>;
}

const FINISH_DURATION_MS = 1000;
const FINISH_LEAD_MS = 300;

const BAKED_TITLE_LAYERS = new Set(['dark_elements', 'logo_white', 'title_white']);
const WATER_LAYERS = new Set(['water_fill', 'water_matte']);

interface PositionKeyframe {
  t: number;
  s: number[];
}

interface LottieLayer {
  nm?: string;
  ks: { p?: { a: number; k: unknown } };
}

const LINEAR_KEYFRAME_TANGENTS = { i: { x: [1, 1], y: [1, 1] }, o: { x: [0, 0], y: [0, 0] } };

const TITLE_LAYERS = new Set(['dark_elements', 'title_white']);

interface LottieShapeItem {
  ty: string;
  it?: LottieShapeItem[];
  [key: string]: unknown;
}

function dotOpacityKeyframes(dot: number, totalFrames: number, stepFrames: number) {
  const keys = [];
  for (let step = 0; step * stepFrames < totalFrames; step++) {
    const visible = step % LOADING_DOT_COUNT >= dot;
    keys.push({ t: step * stepFrames, s: [visible ? 100 : 0], h: 1 });
  }
  return keys;
}

// The baked title's last outlines are its dots.
function withCyclingTitleDots(source: AnimationObject): AnimationObject {
  const stepFrames = Math.round((LOADING_DOT_STEP_MS / 1000) * source.fr);
  return {
    ...source,
    layers: source.layers.map((layer: LottieLayer & { shapes?: LottieShapeItem[] }) => {
      const shapes = layer.shapes ?? [];
      const title = shapes[shapes.length - 1];
      if (layer.nm === undefined || !TITLE_LAYERS.has(layer.nm) || !title?.it) return layer;
      const paths = title.it.filter(item => item.ty === 'sh');
      const fill = title.it.find(item => item.ty === 'fl');
      const transform = title.it.find(item => item.ty === 'tr');
      if (!fill || !transform || paths.length <= LOADING_DOT_COUNT) return layer;
      const dots = paths.slice(-LOADING_DOT_COUNT);
      const dotGroups = dots.map((dot, index) => ({
        ty: 'gr',
        it: [
          dot,
          fill,
          {
            ...transform,
            o: { a: 1, k: dotOpacityKeyframes(index, source.op, stepFrames) },
          },
        ],
      }));
      const letters = { ...title, it: title.it.filter(item => !dots.includes(item)) };
      return { ...layer, shapes: [...shapes.slice(0, -1), letters, ...dotGroups] };
    }),
  };
}

// Counter-scale baked logo and title to preserve their Figma size under cover scaling.
function withUnscaledTitle(source: AnimationObject, coverScale: number): AnimationObject {
  const centre = { a: 0, k: [source.w / 2, source.h / 2] };
  const scale = { a: 0, k: [100 / coverScale, 100 / coverScale] };
  return {
    ...source,
    layers: source.layers.map((layer: LottieLayer) =>
      layer.nm !== undefined && BAKED_TITLE_LAYERS.has(layer.nm)
        ? { ...layer, ks: { ...layer.ks, a: centre, p: centre, s: scale } }
        : layer,
    ),
  };
}

function waterYAt(keys: PositionKeyframe[], frame: number): { y: number; speed: number } {
  const next = keys.findIndex(key => key.t > frame);
  if (next === -1) return { y: keys[keys.length - 1].s[1], speed: 0 };
  if (next === 0) return { y: keys[0].s[1], speed: 0 };
  const prev = keys[next - 1];
  const speed = (keys[next].s[1] - prev.s[1]) / (keys[next].t - prev.t);
  return { y: prev.s[1] + speed * (frame - prev.t), speed };
}

// Only the water level speeds up: fast-forwarding the timeline makes waves and drops flicker.
function withWaterRisingFrom(
  source: AnimationObject,
  frame: number,
  riseFrames: number,
): AnimationObject {
  return {
    ...source,
    layers: source.layers.map((layer: LottieLayer) => {
      if (layer.nm === undefined || !WATER_LAYERS.has(layer.nm) || layer.ks.p?.a !== 1) {
        return layer;
      }
      const keys = layer.ks.p.k as PositionKeyframe[];
      const [x] = keys[0].s;
      const { y: startY, speed } = waterYAt(keys, frame);
      const distance = keys[keys.length - 1].s[1] - startY;
      if (distance === 0) return layer;
      const startSpeed = Math.min(Math.max((speed * riseFrames) / distance, 0), 1);
      const rise = Array.from({ length: riseFrames + 1 }, (_, i) => {
        const u = i / riseFrames;
        const y = startY + distance * (startSpeed * u + (1 - startSpeed) * u * u);
        return { t: frame + i, s: [x, y], ...LINEAR_KEYFRAME_TANGENTS };
      });
      return {
        ...layer,
        ks: {
          ...layer.ks,
          p: { ...layer.ks.p, k: [...keys.filter(key => key.t < frame), ...rise] },
        },
      };
    }),
  };
}

const WATER_FILL_ANIMATIONS = {
  [WalletProcessType.CREATE]: createWallet,
  [WalletProcessType.RESTORE]: restoreWallet,
  [WalletProcessType.DELETE]: deleteWallet,
};

interface WaterFillProcessingProps {
  source: AnimationObject;
  ref?: React.Ref<WaterFillHandle>;
}

const AnimatedLottieView = Animated.createAnimatedComponent(LottieView);

interface WaterFillLottieProps {
  source: AnimationObject;
  progress: Animated.Value;
  opacity: Animated.AnimatedInterpolation<number> | Animated.Value;
  onAnimationLoaded?: () => void;
}

// Memoized: a re-render commits the stale JS value of the native-driven `progress`
// (native because on Android each JS update re-sends the whole JSON `source`).
const WaterFillLottie = React.memo(function WaterFillLottie({
  source,
  progress,
  opacity,
  onAnimationLoaded,
}: WaterFillLottieProps) {
  return (
    <AnimatedLottieView
      source={source}
      progress={progress}
      loop={false}
      resizeMode="cover"
      onAnimationLoaded={onAnimationLoaded}
      style={[StyleSheet.absoluteFill, { opacity }]}
    />
  );
});

const WaterFillProcessing: React.FC<WaterFillProcessingProps> = ({ source, ref }) => {
  const progress = useRef(new Animated.Value(0)).current;
  const finishOpacity = useRef(new Animated.Value(0)).current;
  const baseOpacity = useRef(Animated.subtract(1, finishOpacity)).current;
  const frameRef = useRef(0);
  const finishPromiseRef = useRef<Promise<void> | null>(null);
  const pendingFinishRef = useRef<{ untilFrame: number; resolve: () => void } | null>(null);
  const isFinishingRef = useRef(false);
  const [finishAnimation, setFinishAnimation] = useState<AnimationObject | null>(null);
  const { width, height } = useWindowDimensions();
  const coverScale = Math.max(width / source.w, height / source.h);
  const animation = useMemo(
    () => withCyclingTitleDots(withUnscaledTitle(source, coverScale)),
    [source, coverScale],
  );
  const standbyAnimation = useMemo(() => ({ ...source, layers: [], assets: [] }), [source]);

  useBlockBackButton();

  // The native timeline can start late (JSON parse), so the frame is read from it, not a JS clock.
  useEffect(() => {
    const listenerId = progress.addListener(({ value }) => {
      frameRef.current = value * source.op;
      const pending = pendingFinishRef.current;
      if (pending && frameRef.current >= pending.untilFrame) {
        pendingFinishRef.current = null;
        pending.resolve();
      }
    });
    Animated.timing(progress, {
      toValue: 1,
      duration: (source.op / source.fr) * 1000,
      easing: Easing.linear,
      useNativeDriver: true,
    }).start();
    return () => progress.removeListener(listenerId);
  }, [progress, source]);

  const showFinishAnimation = useCallback(() => {
    if (!isFinishingRef.current) return;
    Animated.timing(finishOpacity, { toValue: 1, duration: 0, useNativeDriver: true }).start();
  }, [finishOpacity]);

  // Android blanks a view while parsing a new `source`, so the copy loads in a hidden view, mounted
  // up front because iOS drops `onAnimationLoaded` for a source set at mount.
  const startFinish = (): Promise<void> => {
    const riseFrom = frameRef.current + (FINISH_LEAD_MS / 1000) * source.fr;
    const riseFrames = Math.round((FINISH_DURATION_MS / 1000) * source.fr);
    const untilFrame = Math.min(riseFrom + riseFrames, source.op);
    if (frameRef.current >= untilFrame) return Promise.resolve();
    if (riseFrom + riseFrames < source.op) {
      isFinishingRef.current = true;
      setFinishAnimation(withWaterRisingFrom(animation, riseFrom, riseFrames));
    }
    return new Promise(resolve => {
      pendingFinishRef.current = { untilFrame, resolve };
    });
  };

  useImperativeHandle(
    ref,
    () => ({
      finish: () => (finishPromiseRef.current ??= startFinish()),
    }),
    [],
  );

  return (
    <View style={[styles.animationContainer, { backgroundColor: AquaPrimitiveColors.aquaBlue500 }]}>
      <StatusBar barStyle="light-content" />
      <WaterFillLottie source={animation} progress={progress} opacity={baseOpacity} />
      <WaterFillLottie
        source={finishAnimation ?? standbyAnimation}
        progress={progress}
        opacity={finishOpacity}
        onAnimationLoaded={showFinishAnimation}
      />
    </View>
  );
};

interface WalletProcessingScreenProps {
  type: WalletProcessType;
  fillRef?: React.Ref<WaterFillHandle>;
}

export const WalletProcessingScreen: React.FC<WalletProcessingScreenProps> = ({
  type,
  fillRef,
}) => {
  const { t } = useTranslation();

  // Create's animation ends with aquaBlue300 water filling the bottom edge, like the other loaders.
  useNavigationBarColor(AquaPrimitiveColors.aquaBlue300, 'light');

  if (type === WalletProcessType.SWITCH) {
    return <DolphinProcessing title={t('walletProcessingSwitching')} />;
  }

  if (type === WalletProcessType.MIGRATE) {
    return <RippleProcessing title={t('loadingTitleMigrating')} />;
  }

  return <WaterFillProcessing ref={fillRef} source={WATER_FILL_ANIMATIONS[type]()} />;
};

const styles = StyleSheet.create({
  animationContainer: {
    flex: 1,
  },
});
