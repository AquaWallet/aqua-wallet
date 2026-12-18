import React, { createContext, useContext, ReactNode, useState, useMemo, useCallback } from 'react';
import { useColorScheme, type ColorSchemeName } from 'react-native';
import {
  LightColors,
  DarkColors,
  AquaBlueColors,
  AquaBlueLightColors,
  AquaThemeColors,
  AquaPrimitiveColors,
} from './colors';
import { spacing, AquaSpacing } from './spacing';

export { AquaAddressTypography } from './typography';

/** Mode stored in settings: 'system' resolves at runtime based on OS preference */
export type ThemeMode = 'light' | 'system' | 'dark';

/** Skin (color palette family) stored in settings */
export type ThemeSkin = 'default' | 'aquaBlue';

/** Resolved runtime theme type. */
export type ThemeType = 'light' | 'dark';

export interface AquaTheme {
  colors: AquaThemeColors;
  type: ThemeType;
  spacing: AquaSpacing;
  boxShadow: {
    shadowColor: string;
    shadowOffset: { width: number; height: number };
    shadowOpacity: number;
    shadowRadius: number;
    elevation: number; // Android
  };
}

const BASE_BOX_SHADOW = {
  shadowColor: AquaPrimitiveColors.black,
  shadowOffset: { width: 0, height: 0 },
  shadowOpacity: 0,
  shadowRadius: 0,
  elevation: 0,
};

export const LightTheme: AquaTheme = {
  colors: LightColors,
  type: 'light',
  spacing,
  boxShadow: BASE_BOX_SHADOW,
};

export const DarkTheme: AquaTheme = {
  colors: DarkColors,
  type: 'dark',
  spacing,
  boxShadow: BASE_BOX_SHADOW,
};

const AquaBlueLightTheme: AquaTheme = {
  colors: AquaBlueLightColors,
  type: 'dark',
  spacing,
  boxShadow: BASE_BOX_SHADOW,
};

const AquaBlueDarkTheme: AquaTheme = {
  colors: AquaBlueColors,
  type: 'dark',
  spacing,
  boxShadow: BASE_BOX_SHADOW,
};

export function resolveTheme(
  mode: ThemeMode,
  skin: ThemeSkin,
  colorScheme: ColorSchemeName | null,
): AquaTheme {
  const resolved: ThemeType =
    mode === 'system' ? (colorScheme === 'dark' ? 'dark' : 'light') : mode;

  if (skin === 'aquaBlue') {
    return resolved === 'dark' ? AquaBlueDarkTheme : AquaBlueLightTheme;
  }

  return resolved === 'dark' ? DarkTheme : LightTheme;
}

const ThemeContext = createContext<{
  theme: AquaTheme;
  themeMode: ThemeMode;
  themeSkin: ThemeSkin;
  setThemeMode: (mode: ThemeMode) => void;
  setThemeSkin: (skin: ThemeSkin) => void;
}>({
  theme: LightTheme,
  themeMode: 'light',
  themeSkin: 'default',
  setThemeMode: () => {},
  setThemeSkin: () => {},
});

export interface AquaThemeScopeProps {
  children: ReactNode;
  /** Fixed theme for this subtree (e.g. brand screens that always use light). */
  theme: AquaTheme;
}

/**
 * Overrides theme for a subtree without changing the user's global theme setting.
 */
export const AquaThemeScope: React.FC<AquaThemeScopeProps> = ({ theme: scopedTheme, children }) => {
  const parent = useContext(ThemeContext);
  return (
    <ThemeContext.Provider value={{ ...parent, theme: scopedTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};

export interface AquaThemeProviderProps {
  children: ReactNode;
  themeMode?: ThemeMode;
  themeSkin?: ThemeSkin;
  onThemeModeChange?: (mode: ThemeMode) => void;
  onThemeSkinChange?: (skin: ThemeSkin) => void;
}

export const AquaThemeProvider: React.FC<AquaThemeProviderProps> = ({
  children,
  themeMode: initialMode = 'system',
  themeSkin: initialSkin = 'default',
  onThemeModeChange,
  onThemeSkinChange,
}) => {
  const [themeMode, setThemeModeState] = useState<ThemeMode>(initialMode);
  const [themeSkin, setThemeSkinState] = useState<ThemeSkin>(initialSkin);
  const colorScheme = useColorScheme();

  const theme = useMemo(
    () => resolveTheme(themeMode, themeSkin, colorScheme),
    [themeMode, themeSkin, colorScheme],
  );

  const setThemeMode = useCallback(
    (mode: ThemeMode) => {
      setThemeModeState(mode);
      onThemeModeChange?.(mode);
    },
    [onThemeModeChange],
  );

  const setThemeSkin = useCallback(
    (skin: ThemeSkin) => {
      setThemeSkinState(skin);
      onThemeSkinChange?.(skin);
    },
    [onThemeSkinChange],
  );

  return (
    <ThemeContext.Provider value={{ theme, themeMode, themeSkin, setThemeMode, setThemeSkin }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useAquaTheme = () => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useAquaTheme must be used within AquaThemeProvider');
  }
  return context;
};
