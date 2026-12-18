import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Svg, { Defs, RadialGradient, Stop, Rect } from 'react-native-svg';

interface BlobDef {
  id: string;
  color: string;
  size: number;
  cx: number;
  cy: number;
  dx: number;
  dy: number;
  duration: number;
  minOpacity: number;
  maxOpacity: number;
}

const SOFT_PINK = '#F4B6D9';
const PINK_BRIGHT = '#EC97C8';
const LAVENDER = '#C7B7F0';
const ORCHID = '#A87BD6';
const DEEP_PURPLE = '#6E4AA6';
const DEEP_PURPLE_DARK = '#553A8C';

const BASE_GRADIENT = [SOFT_PINK, LAVENDER, DEEP_PURPLE];

const BLOBS: BlobDef[] = [
  {
    id: 'ctaSaylorBlobPurple',
    color: DEEP_PURPLE,
    size: 340,
    cx: 300,
    cy: 178,
    dx: -14,
    dy: -10,
    duration: 7600,
    minOpacity: 0.34,
    maxOpacity: 0.66,
  },
  {
    id: 'ctaSaylorBlobPurpleDark',
    color: DEEP_PURPLE_DARK,
    size: 260,
    cx: 44,
    cy: 190,
    dx: 12,
    dy: -8,
    duration: 8400,
    minOpacity: 0.24,
    maxOpacity: 0.5,
  },
  {
    id: 'ctaSaylorBlobPink',
    color: SOFT_PINK,
    size: 300,
    cx: 40,
    cy: 36,
    dx: 14,
    dy: 12,
    duration: 7000,
    minOpacity: 0.28,
    maxOpacity: 0.58,
  },
  {
    id: 'ctaSaylorBlobPinkBright',
    color: PINK_BRIGHT,
    size: 220,
    cx: 96,
    cy: 118,
    dx: 12,
    dy: -10,
    duration: 9000,
    minOpacity: 0.2,
    maxOpacity: 0.46,
  },
  {
    id: 'ctaSaylorBlobLavender',
    color: LAVENDER,
    size: 300,
    cx: 300,
    cy: 40,
    dx: -12,
    dy: 10,
    duration: 6400,
    minOpacity: 0.22,
    maxOpacity: 0.5,
  },
  {
    id: 'ctaSaylorBlobOrchid',
    color: ORCHID,
    size: 260,
    cx: 172,
    cy: 108,
    dx: -10,
    dy: 12,
    duration: 9500,
    minOpacity: 0.16,
    maxOpacity: 0.42,
  },
];

const Blob: React.FC<{ def: BlobDef }> = ({ def }) => {
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(anim, { toValue: 1, duration: def.duration, useNativeDriver: true }),
        Animated.timing(anim, { toValue: 0, duration: def.duration, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [anim, def.duration]);

  const opacity = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [def.minOpacity, def.maxOpacity],
  });
  const translateX = anim.interpolate({ inputRange: [0, 1], outputRange: [0, def.dx] });
  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [0, def.dy] });
  const scale = anim.interpolate({ inputRange: [0, 1], outputRange: [0.95, 1.08] });

  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        width: def.size,
        height: def.size,
        left: def.cx - def.size / 2,
        top: def.cy - def.size / 2,
        opacity,
        transform: [{ translateX }, { translateY }, { scale }],
      }}
    >
      <Svg style={StyleSheet.absoluteFill}>
        <Defs>
          <RadialGradient id={def.id} cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={def.color} stopOpacity={0.9} />
            <Stop offset="0.55" stopColor={def.color} stopOpacity={0.45} />
            <Stop offset="1" stopColor={def.color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${def.id})`} />
      </Svg>
    </Animated.View>
  );
};

export const SaylorGlowLayer: React.FC = () => (
  <Animated.View style={StyleSheet.absoluteFill} pointerEvents="none">
    <LinearGradient
      colors={BASE_GRADIENT}
      locations={[0, 0.5, 1]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={StyleSheet.absoluteFill}
    />
    {BLOBS.map(def => (
      <Blob key={def.id} def={def} />
    ))}
  </Animated.View>
);
