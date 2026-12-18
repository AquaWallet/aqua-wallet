import { logger } from '../utils/logger';

const LOG_TAG = 'Colors';

export const AquaPrimitiveColors = {
  white: '#FFFFFF',
  white80: 'rgba(255, 255, 255, 0.8)',
  white60: 'rgba(255, 255, 255, 0.6)',
  white30: 'rgba(255, 255, 255, 0.3)',
  black: '#000000',
  shadow: 'rgba(0, 0, 0, 0.06)',
  shadowDark: 'rgba(0, 0, 0, 0.2)',
  shadowDropdown: 'rgba(0, 0, 0, 0.16)',
  shadowGlass: 'rgba(0, 0, 0, 0.06)',

  gray50: '#F6F7F8',
  gray60: '#F3F5F6',
  gray100: '#E5EBF0',
  gray200: '#CCD8E1',
  gray300: '#B2C4D2',
  gray400: '#98B1C3',
  gray500: '#697E8D',
  gray600: '#4A5C68',
  gray700: '#374550',
  gray750: '#2C3A43',
  gray800: '#1F2B33',
  gray850: '#172026',
  gray900: '#121A20',
  gray950: '#0D1419',
  gray1000: '#080D11',
  gray: '#697E8D',
  systemGray: '#D0D5DC',

  glaucous50: '#F2F5F9',
  glaucous100: '#DDE3EC',
  glaucous200: '#C0CAD9',
  glaucous300: '#9CAAC0',
  glaucous400: '#7A879B',
  glaucous500: '#5A6980',
  glaucous600: '#4D5B72',
  glaucous700: '#3D495D',
  glaucous750: '#333E51',
  glaucous800: '#273142',
  glaucous850: '#21293B',
  glaucous900: '#1B2334',
  glaucous950: '#131927',
  glaucous1000: '#0D121D',
  glaucous: '#5A6980',

  aquaBlue50: '#F7FDFF',
  aquaBlue100: '#C9F4FF',
  aquaBlue200: '#5ADBFB',
  aquaBlue300: '#00C7F9',
  aquaBlue400: '#01B0E7',
  aquaBlue500: '#009AD6',
  aquaBlue600: '#0082B5',
  aquaBlue700: '#03709A',
  aquaBlue750: '#066286',
  aquaBlue800: '#085370',
  aquaBlue850: '#0A465E',
  aquaBlue900: '#0C394C',
  aquaBlue950: '#1A2E36',
  aquaBlue1000: '#101E24',
  aquaBlue: '#009AD6',
  aquaBlue16: 'rgba(0, 154, 214, 0.16)',
  aquaBlue4: 'rgba(0, 154, 214, 0.04)',
  aquaBlue300_16: 'rgba(0, 199, 249, 0.16)',
  backgroundSkyBlue: '#87CEEB',
  /**
   * @deprecated Legacy color — not in the modern ui_components palette.
   * Consider aquaBlue400 (#01B0E7) for a lighter accent or aquaBlue500 (#009AD6) for brand blue.
   */
  blueGreen: '#00A1CC',

  palatinateBlue50: '#EBF0FF',
  palatinateBlue100: '#AEC4FE',
  palatinateBlue200: '#86A6FE',
  palatinateBlue300: '#5D88FD',
  palatinateBlue400: '#356AFD',
  palatinateBlue500: '#0242F2',
  palatinateBlue600: '#0237CA',
  palatinateBlue700: '#022DA1',
  palatinateBlue750: '#022173',
  palatinateBlue800: '#021C64',
  palatinateBlue850: '#02144F',
  palatinateBlue900: '#02103C',
  palatinateBlue950: '#010B28',
  palatinateBlue1000: '#010514',
  palatinateBlue: '#0242F2',
  palatinateBlue16: 'rgba(2, 66, 242, 0.16)',
  palatinateBlue4: 'rgba(2, 66, 242, 0.5)',

  aquaGreen300: '#13CDC2',
  aquaGreen400: '#12BCB2',
  aquaGreen500: '#00A398',
  aquaGreen600: '#008F85',
  aquaGreen: '#00A398',
  aquaGreen16: 'rgba(0, 163, 152, 0.16)',
  aquaGreen4: 'rgba(0, 163, 152, 0.04)',

  amber400: '#FFC20A',
  amber500: '#F7B900',
  amber600: '#E0A800',
  amber: '#F7B900',
  amber16: 'rgba(247, 185, 0, 0.16)',
  amber4: 'rgba(247, 185, 0, 0.04)',

  vermilion300: '#FF5C5C',
  vermilion400: '#FF4747',
  vermilion500: '#FF2E2E',
  vermilion600: '#E92424',
  vermilion: '#FF2E2E',
  vermilion16: 'rgba(255, 46, 46, 0.16)',
  vermilion4: 'rgba(255, 46, 46, 0.04)',
  vermilion300_16: 'rgba(255, 92, 92, 0.16)',

  bitcoin400: '#F9AC4E',
  bitcoin500: '#F7931A',
  bitcoin600: '#EC8609',
  bitcoin: '#F7931A',

  tether400: '#00CCCC',
  tether500: '#009393',
  tether600: '#007A7A',
  tether: '#009393',

  depix400: '#DDF8F5',
  depix500: '#AEEAE4',
} as const;

export interface AquaThemeColors {
  textPrimary: string;
  textSecondary: string;
  textTertiary: string;
  textInverse: string;

  surfacePrimary: string;
  surfaceBorderPrimary: string;
  surfaceSecondary: string;
  surfaceBorderSecondary: string;
  surfaceTertiary: string;
  surfaceInverse: string;
  surfaceBackground: string;
  surfaceSelected: string;
  surfaceBorderSelected: string;
  sheetGrabber: string;

  glassSurface: string;
  glassInverse: string;
  glassBackground: string;

  accentBrand: string;
  accentBrandTransparent: string;
  accentBrandWave: string;
  accentBrandWaveSubtle: string;
  accentSuccess: string;
  accentSuccessTransparent: string;
  accentWarning: string;
  accentWarningTransparent: string;
  accentDanger: string;
  accentDangerTransparent: string;

  chipSuccessBackgroundColor: string;
  chipErrorBackgroundColor: string;
  chipSuccessForegroundColor: string;
  chipErrorForegroundColor: string;
}

export const LightColors: AquaThemeColors = {
  textPrimary: AquaPrimitiveColors.gray1000,
  textSecondary: AquaPrimitiveColors.gray700,
  textTertiary: AquaPrimitiveColors.gray500,
  textInverse: AquaPrimitiveColors.white,

  surfacePrimary: AquaPrimitiveColors.white,
  surfaceBorderPrimary: AquaPrimitiveColors.gray50,
  surfaceSecondary: AquaPrimitiveColors.gray50,
  surfaceBorderSecondary: AquaPrimitiveColors.gray100,
  surfaceTertiary: AquaPrimitiveColors.gray100,
  surfaceInverse: AquaPrimitiveColors.gray900,
  surfaceBackground: AquaPrimitiveColors.gray60,
  surfaceSelected: AquaPrimitiveColors.aquaBlue4,
  surfaceBorderSelected: AquaPrimitiveColors.aquaBlue100,
  sheetGrabber: AquaPrimitiveColors.systemGray,

  glassSurface: 'rgba(255, 255, 255, 0.5)',
  glassInverse: 'rgba(0, 0, 0, 0.85)',
  glassBackground: 'rgba(246, 247, 248, 0.3)',

  accentBrand: AquaPrimitiveColors.aquaBlue500,
  accentBrandTransparent: AquaPrimitiveColors.aquaBlue16,
  accentBrandWave: AquaPrimitiveColors.aquaBlue300,
  accentBrandWaveSubtle: AquaPrimitiveColors.aquaBlue400,
  accentSuccess: AquaPrimitiveColors.aquaGreen600,
  accentSuccessTransparent: AquaPrimitiveColors.aquaGreen16,
  accentWarning: AquaPrimitiveColors.amber600,
  accentWarningTransparent: AquaPrimitiveColors.amber16,
  accentDanger: AquaPrimitiveColors.vermilion600,
  accentDangerTransparent: AquaPrimitiveColors.vermilion16,

  chipSuccessBackgroundColor: AquaPrimitiveColors.aquaGreen16,
  chipErrorBackgroundColor: AquaPrimitiveColors.vermilion16,
  chipSuccessForegroundColor: AquaPrimitiveColors.aquaGreen600,
  chipErrorForegroundColor: AquaPrimitiveColors.vermilion500,
};

export const DarkColors: AquaThemeColors = {
  textPrimary: AquaPrimitiveColors.gray50,
  textSecondary: AquaPrimitiveColors.gray200,
  textTertiary: AquaPrimitiveColors.gray500,
  textInverse: AquaPrimitiveColors.black,

  surfacePrimary: AquaPrimitiveColors.gray850,
  surfaceBorderPrimary: AquaPrimitiveColors.gray800,
  surfaceSecondary: AquaPrimitiveColors.gray800,
  surfaceBorderSecondary: AquaPrimitiveColors.gray750,
  surfaceTertiary: AquaPrimitiveColors.gray750,
  surfaceInverse: AquaPrimitiveColors.gray50,
  surfaceBackground: AquaPrimitiveColors.gray1000,
  surfaceSelected: AquaPrimitiveColors.aquaBlue16,
  surfaceBorderSelected: AquaPrimitiveColors.aquaBlue800,
  sheetGrabber: AquaPrimitiveColors.gray750,

  glassSurface: 'rgba(23, 32, 38, 0.5)',
  glassInverse: 'rgba(255, 255, 255, 0.85)',
  glassBackground: 'rgba(8, 13, 17, 0.3)',

  accentBrand: AquaPrimitiveColors.aquaBlue300,
  accentBrandTransparent: AquaPrimitiveColors.aquaBlue16,
  accentBrandWave: AquaPrimitiveColors.aquaBlue500,
  accentBrandWaveSubtle: AquaPrimitiveColors.aquaBlue400,
  accentSuccess: AquaPrimitiveColors.aquaGreen400,
  accentSuccessTransparent: AquaPrimitiveColors.aquaGreen16,
  accentWarning: AquaPrimitiveColors.amber400,
  accentWarningTransparent: AquaPrimitiveColors.amber16,
  accentDanger: AquaPrimitiveColors.vermilion400,
  accentDangerTransparent: AquaPrimitiveColors.vermilion16,

  chipSuccessBackgroundColor: AquaPrimitiveColors.aquaGreen16,
  chipErrorBackgroundColor: AquaPrimitiveColors.vermilion16,
  chipSuccessForegroundColor: AquaPrimitiveColors.aquaGreen400,
  chipErrorForegroundColor: AquaPrimitiveColors.vermilion400,
};

export const AquaBlueColors: AquaThemeColors = {
  textPrimary: AquaPrimitiveColors.white,
  textSecondary: AquaPrimitiveColors.white80,
  textTertiary: AquaPrimitiveColors.white60,
  textInverse: AquaPrimitiveColors.palatinateBlue750,

  surfacePrimary: AquaPrimitiveColors.aquaBlue800,
  surfaceBorderPrimary: AquaPrimitiveColors.aquaBlue750,
  surfaceSecondary: AquaPrimitiveColors.aquaBlue700,
  surfaceBorderSecondary: AquaPrimitiveColors.aquaBlue600,
  surfaceTertiary: AquaPrimitiveColors.aquaBlue600,
  surfaceInverse: AquaPrimitiveColors.aquaBlue50,
  surfaceBackground: AquaPrimitiveColors.aquaBlue850,
  surfaceSelected: AquaPrimitiveColors.aquaBlue300_16,
  surfaceBorderSelected: AquaPrimitiveColors.aquaBlue400,
  sheetGrabber: AquaPrimitiveColors.aquaBlue700,

  glassSurface: 'rgba(6, 98, 134, 0.5)',
  glassInverse: 'rgba(247, 253, 255, 0.85)',
  glassBackground: 'rgba(10, 70, 94, 0.3)',

  accentBrand: AquaPrimitiveColors.aquaBlue300,
  accentBrandTransparent: AquaPrimitiveColors.aquaBlue300_16,
  accentBrandWave: AquaPrimitiveColors.aquaBlue500,
  accentBrandWaveSubtle: AquaPrimitiveColors.aquaBlue400,
  accentSuccess: AquaPrimitiveColors.aquaGreen300,
  accentSuccessTransparent: AquaPrimitiveColors.aquaGreen16,
  accentWarning: AquaPrimitiveColors.amber600,
  accentWarningTransparent: AquaPrimitiveColors.amber16,
  accentDanger: AquaPrimitiveColors.vermilion300,
  accentDangerTransparent: AquaPrimitiveColors.vermilion300_16,

  chipSuccessBackgroundColor: AquaPrimitiveColors.aquaBlue16,
  chipErrorBackgroundColor: AquaPrimitiveColors.aquaBlue16,
  chipSuccessForegroundColor: AquaPrimitiveColors.aquaGreen300,
  chipErrorForegroundColor: AquaPrimitiveColors.vermilion300,
};

export const AquaBlueLightColors: AquaThemeColors = {
  ...AquaBlueColors,
  surfacePrimary: AquaPrimitiveColors.aquaBlue500,
  surfaceBackground: AquaPrimitiveColors.aquaBlue600,
  glassBackground: 'rgba(0, 130, 181, 0.3)',
};

export const AquaGradient = {
  colors: [LightColors.accentBrand, AquaPrimitiveColors.aquaBlue300],
  start: { x: 1, y: 0 },
  end: { x: 0, y: 1 },
};

export const AquaDimmerColor = 'rgba(0, 0, 0, 0.5)';

/**
 * Add opacity to a hex color
 * @param hexColor - e.g. '#FF0000'
 * @param opacity - Value between 0 and 1
 * @returns RGBA color string
 */
export const withOpacity = (hexColor: string, opacity: number): string => {
  const hex = hexColor.replace('#', '');
  const r = parseInt(hex.substring(0, 2), 16);
  const g = parseInt(hex.substring(2, 4), 16);
  const b = parseInt(hex.substring(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${opacity})`;
};

/** Multiplies a hex or rgba() color's alpha by `factor`, as `opacity` would on the element. */
export const fadeColor = (color: string, factor: number): string => {
  const rgba = color.match(/^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/);
  if (rgba) {
    return `rgba(${rgba[1]}, ${rgba[2]}, ${rgba[3]}, ${Number(rgba[4]) * factor})`;
  }
  return withOpacity(color, factor);
};

export const withRgbaAlpha = (rgbaColor: string, alpha: number): string => {
  const result = rgbaColor.replace(/,\s*[\d.]+\)$/, `, ${alpha})`);
  if (__DEV__ && result === rgbaColor) {
    logger.warn(LOG_TAG, 'withRgbaAlpha expects an rgba() color', rgbaColor);
  }
  return result;
};
