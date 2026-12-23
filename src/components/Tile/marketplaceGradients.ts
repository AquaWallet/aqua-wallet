import type { MarketplaceConfigColor } from '../../services/marketplace/types';
import type { AquaGlowPalette, AquaGlowSpot } from '../Gradient/AquaGlowGradient';

// Figma's blurred shapes as soft radial glows: Android can't blur this much. Positions are
// percentages of the tile and never negative: Android drops a negative one and centers the glow.
const spot = (color: string, cx: number, cy: number, r: number, opacity: number): AquaGlowSpot => ({
  color,
  cx: `${cx}%`,
  cy: `${cy}%`,
  r: `${r}%`,
  opacity,
  falloff: 'soft',
});

const flat = (color: string): AquaGlowPalette['base'] => ({ colors: [color, color] });

interface DesignPalette {
  main: string;
  bright: string;
  deep: string;
  accentA: string;
  accentB: string;
}

const deepCorner = (deep: string) => spot(deep, 19, 131, 100, 1);

// Each layout's glows are fitted to its Figma render; the Figma layers don't map to them one to one.
const glowBlob = ({ main, bright, deep, accentA, accentB }: DesignPalette): AquaGlowPalette => ({
  base: flat(main),
  glows: [
    spot(accentB, 78, 76, 68, 0.5),
    spot(bright, 59, 7, 85, 0.74),
    spot(accentA, 61, 40, 72, 0.49),
    deepCorner(deep),
  ],
});

const glowBlobLeft = ({
  main,
  bright,
  deep,
  accentA,
  accentB,
}: DesignPalette): AquaGlowPalette => ({
  base: flat(main),
  glows: [
    spot(accentB, 26, 68, 65, 0.5),
    spot(bright, 55, 24, 80, 0.54),
    spot(accentA, 62, 45, 66, 0.37),
    deepCorner(deep),
  ],
});

type TopLightPalette = DesignPalette & { tint: string };

const topLight = ({
  main,
  bright,
  deep,
  accentA,
  accentB,
  tint,
}: TopLightPalette): AquaGlowPalette => ({
  base: flat(main),
  glows: [
    spot(tint, 52, 14, 74, 0.98),
    spot(bright, 65, 0, 79, 0.77),
    spot(accentA, 67, 88, 63, 0.34),
    spot(accentB, 88, 60, 76, 0.43),
    deepCorner(deep),
  ],
});

// Design drew Swaps and Stocks by hand: other glow sizes, and the deep corner under the glows.
const handDrawnTopLight = ({
  main,
  bright,
  deep,
  accentA,
  accentB,
  tint,
}: TopLightPalette): AquaGlowPalette => ({
  base: flat(main),
  glows: [
    deepCorner(deep),
    spot(tint, 52, 13, 78, 1),
    spot(bright, 65, 0, 56, 0.65),
    spot(accentA, 49, 66, 77, 0.27),
    spot(accentB, 87, 66, 81, 0.42),
  ],
});

const band = ({ main, bright, deep, accentA, accentB }: DesignPalette): AquaGlowPalette => ({
  base: flat(main),
  glows: [
    deepCorner(deep),
    spot(accentA, 78, 7, 52, 0.72),
    spot(bright, 29, 13, 46, 0.68),
    spot(bright, 86, 62, 64, 0.72),
    spot(accentB, 86, 101, 67, 0.52),
  ],
});

interface DesignTile {
  gradient: AquaGlowPalette;
  /** The flat circle behind a partner logo on the tile. */
  logoCircle?: string;
}

// Palettes from design's reference table for the Marketplace tiles.
const DS_TILES = {
  buySell: {
    gradient: glowBlob({
      main: '#F7931A',
      bright: '#FFA81A',
      deep: '#D9480F',
      accentA: '#FFC21A',
      accentB: '#F4711F',
    }),
  },
  swaps: {
    gradient: handDrawnTopLight({
      main: '#1B93E2',
      bright: '#57B3FB',
      deep: '#06629B',
      accentA: '#22B5AE',
      accentB: '#22B5AE',
      tint: '#91E2DC',
    }),
  },
  comms: {
    gradient: band({
      main: '#7B8187',
      bright: '#9A9FA6',
      deep: '#4E5359',
      accentA: '#7C97A3',
      accentB: '#8F90A7',
    }),
  },
  giftCards: {
    gradient: glowBlobLeft({
      main: '#E34992',
      bright: '#FB78B0',
      deep: '#A70D63',
      accentA: '#BB7BFA',
      accentB: '#FB676E',
    }),
  },
  stocks: {
    gradient: handDrawnTopLight({
      main: '#567CAF',
      bright: '#6A9ADB',
      deep: '#2A4E7D',
      accentA: '#1C9AC2',
      accentB: '#7F81D9',
      tint: '#ABD9ED',
    }),
  },
  loans: {
    gradient: glowBlobLeft({
      main: '#986BF6',
      bright: '#B297FB',
      deep: '#6A37BF',
      accentA: '#DE69DC',
      accentB: '#719AFA',
    }),
  },
  dolphinCard: {
    gradient: glowBlob({
      main: '#00A398',
      bright: '#26C5B8',
      deep: '#086E66',
      accentA: '#22B1CF',
      accentB: '#23BC74',
    }),
  },
  moneyBadger: {
    gradient: topLight({
      main: '#DF911E',
      bright: '#FCB358',
      deep: '#A16502',
      accentA: '#FC9C60',
      accentB: '#E5B825',
      tint: '#EDC8B3',
    }),
    logoCircle: '#B0720D',
  },
  useBitcoin: {
    gradient: topLight({
      main: '#1C8EA9',
      bright: '#22AFD1',
      deep: '#025C70',
      accentA: '#1FA79F',
      accentB: '#1C96F5',
      tint: '#91E2DB',
    }),
    logoCircle: '#135D73',
  },
  havenAi: {
    gradient: topLight({
      main: '#2C2C33',
      bright: '#454458',
      deep: '#08080D',
      accentA: '#293D58',
      accentB: '#453451',
      tint: '#BFD3ED',
    }),
  },
  depix: {
    gradient: topLight({
      main: '#1DA47A',
      bright: '#26C795',
      deep: '#076F51',
      accentA: '#22B4B5',
      accentB: '#60B81E',
      tint: '#90E2E2',
    }),
    logoCircle: '#165C4A',
  },
  // Its own layout: a bottom-left to top-right blend under two warm glows.
  chapSmart: {
    gradient: {
      base: {
        colors: ['#8A5418', '#A85C18', '#D2680F', '#F1730A', '#F27309'],
        locations: [0, 0.3, 0.6, 0.85, 1],
        start: { x: 0, y: 1 },
        end: { x: 1, y: 0 },
      },
      glows: [
        spot('#FEA26D', 86, 21, 86, 0.47),
        spot('#F1730A', 57, 35, 71, 0.36),
        deepCorner('#915A1A'),
      ],
    },
    logoCircle: '#6A4013',
  },
} satisfies Record<string, DesignTile>;

interface BrandTileColors {
  base: string;
  glow: { inner: string; outer: string };
  /** `under` draws it beneath the glow. */
  highlight: { color: string; under: boolean };
  shade: string;
}

const brandGradient = ({ base, glow, highlight, shade }: BrandTileColors): AquaGlowPalette => {
  const top = spot(highlight.color, 59, 5, 72, 0.75);
  return {
    base: flat(base),
    glows: [
      ...(highlight.under ? [top] : []),
      spot(glow.outer, 35, 28, 78, 0.75),
      spot(glow.inner, 36, 68, 45, 0.2),
      ...(highlight.under ? [] : [top]),
      spot(shade, 15, 8, 70, 0.45),
    ],
  };
};

interface Hsl {
  h: number;
  s: number;
  l: number;
}

type Rgb = [number, number, number];

const hexToRgb = (hex: string): Rgb => [
  parseInt(hex.slice(1, 3), 16) / 255,
  parseInt(hex.slice(3, 5), 16) / 255,
  parseInt(hex.slice(5, 7), 16) / 255,
];

const hexToHsl = (hex: string): Hsl => {
  const [r, g, b] = hexToRgb(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) {
    return { h: 0, s: 0, l: l * 100 };
  }
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s: s * 100, l: l * 100 };
};

const clampPercent = (value: number) => Math.min(100, Math.max(0, value));

const hslToHex = ({ h, s, l }: Hsl): string => {
  const sat = clampPercent(s) / 100;
  const light = clampPercent(l) / 100;
  const chroma = (1 - Math.abs(2 * light - 1)) * sat;
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    const value = light - (chroma / 2) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`.toUpperCase();
};

/** `lightness` from -1 (black) to 1 (white). */
const shift = (
  hex: string,
  { lightness, saturation = 0 }: { lightness: number; saturation?: number },
) => {
  const { h, s, l } = hexToHsl(hex);
  const shifted = lightness >= 0 ? l + (100 - l) * lightness : l * (1 + lightness);
  return hslToHex({ h, s: s + saturation, l: shifted });
};

/** A tile outside design's table, from its brand color; `accent` adds a second hue. */
const deriveTileColors = (brand: string, accent?: string): BrandTileColors => ({
  base: brand,
  glow: {
    inner: accent ?? shift(brand, { lightness: 0.22 }),
    outer: shift(brand, { lightness: -0.14, saturation: -7 }),
  },
  highlight: {
    color: accent ? shift(accent, { lightness: 0.45 }) : shift(brand, { lightness: 0.72 }),
    under: accent !== undefined,
  },
  shade: shift(brand, { lightness: -0.35, saturation: -8 }),
});

export type MarketplaceTileColor =
  | keyof typeof DS_TILES
  | { brand: string; accent?: string }
  | MarketplaceConfigColor;

export const NEUTRAL_TILE_COLOR: MarketplaceTileColor = { brand: '#5B6B78' };

const designTile = (key: keyof typeof DS_TILES): DesignTile => DS_TILES[key];

// The config holds design's main, bright and first accent colors, and its deep color as the corner.
const configGradient = ({
  gradient: [main, bright, accent],
  corner,
}: MarketplaceConfigColor): AquaGlowPalette =>
  glowBlob({ main, bright, deep: corner, accentA: accent, accentB: accent });

export const marketplaceTileGradient = (color: MarketplaceTileColor): AquaGlowPalette => {
  if (typeof color === 'string') {
    return designTile(color).gradient;
  }
  return 'gradient' in color
    ? configGradient(color)
    : brandGradient(deriveTileColors(color.brand, color.accent));
};

const rgbToHex = (rgb: Rgb) =>
  `#${rgb
    .map(c =>
      Math.round(c * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`.toUpperCase();

const relativeLuminance = (hex: string) => {
  const [r, g, b] = hexToRgb(hex).map(c =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrastRatio = (a: string, b: string) => {
  const [lighter, darker] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
};

const percent = (value: string) => parseFloat(value) / 100;

// Mirrors AquaGlowGradient's soft falloff: full opacity at the center, 60% at 0.45, none at 1.
const softGlowOpacity = (opacity: number, distance: number) => {
  if (distance >= 1) {
    return 0;
  }
  return distance <= 0.45
    ? opacity * (1 - (0.4 * distance) / 0.45)
    : opacity * 0.6 * (1 - (distance - 0.45) / 0.55);
};

const mix = (from: Rgb, to: Rgb, amount: number) =>
  from.map((c, i) => c * (1 - amount) + to[i] * amount) as Rgb;

/** The color a square palette paints at its center, where an icon tile's logo sits. */
const centerColor = ({ base: { colors, locations }, glows = [] }: AquaGlowPalette): string => {
  const stops = locations ?? colors.map((_, i) => i / (colors.length - 1));
  const next = Math.max(
    1,
    stops.findIndex(stop => stop >= 0.5),
  );
  const halfway = (0.5 - stops[next - 1]) / (stops[next] - stops[next - 1]);
  return rgbToHex(
    glows.reduce<Rgb>((color, glow) => {
      const distance = Math.hypot(0.5 - percent(glow.cx), 0.5 - percent(glow.cy)) / percent(glow.r);
      return mix(color, hexToRgb(glow.color), softGlowOpacity(glow.opacity, distance));
    }, mix(hexToRgb(colors[next - 1]), hexToRgb(colors[next]), halfway)),
  );
};

// WCAG's minimum contrast for graphics.
const MIN_LOGO_CONTRAST = 3;
const DARK_LOGO_LUMINANCE = 0.18;
const SHADE_STEPS = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9];

const readsOn = (logoColor: string, background: string) =>
  contrastRatio(logoColor, background) >= MIN_LOGO_CONTRAST;

// Light and brand-colored logos need a darker background, dark logos a lighter one.
const shadeDirection = (logoColor: string) =>
  relativeLuminance(logoColor) > DARK_LOGO_LUMINANCE ? -1 : 1;

const shiftPalette = ({ base, glows }: AquaGlowPalette, lightness: number): AquaGlowPalette => ({
  base: { ...base, colors: base.colors.map(color => shift(color, { lightness })) },
  glows: glows?.map(glow => ({ ...glow, color: shift(glow.color, { lightness }) })),
});

/**
 * A partner logo's icon: the tile's palette when the logo reads on its center; otherwise every
 * color shifted to the nearest shade that does.
 */
export const marketplaceLogoIconGradient = (
  color: MarketplaceTileColor,
  logoColor: string,
): AquaGlowPalette => {
  const palette = marketplaceTileGradient(color);
  if (readsOn(logoColor, centerColor(palette))) {
    return palette;
  }
  const direction = shadeDirection(logoColor);
  const shaded = SHADE_STEPS.map(step => shiftPalette(palette, direction * step));
  return shaded.find(p => readsOn(logoColor, centerColor(p))) ?? shaded[shaded.length - 1];
};

/** The DS circle color, or the icon's color, shifted until the logo reads on it. */
export const marketplaceLogoCircleColor = (
  color: MarketplaceTileColor,
  logoColor: string,
): string => {
  const start =
    (typeof color === 'string' ? designTile(color).logoCircle : undefined) ??
    centerColor(marketplaceLogoIconGradient(color, logoColor));
  if (readsOn(logoColor, start)) {
    return start;
  }
  const direction = shadeDirection(logoColor);
  const shades = SHADE_STEPS.map(step => shift(start, { lightness: direction * step }));
  return shades.find(c => readsOn(logoColor, c)) ?? shades[shades.length - 1];
};
