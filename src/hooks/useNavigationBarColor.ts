import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import SystemNavigationBar from 'react-native-system-navigation-bar';

/** Colour of the bar's buttons, not of the bar: `'dark'` for a light background. */
export type NavigationBarIconStyle = 'light' | 'dark';

interface NavigationBarEntry {
  color: string;
  iconStyle: NavigationBarIconStyle;
}

const entries: NavigationBarEntry[] = [];

function applyTopEntry(): void {
  const top = entries[entries.length - 1];
  if (Platform.OS !== 'android' || top === undefined) {
    return;
  }
  // 'navigation' only: the status bar's icons belong to each screen's <StatusBar>.
  SystemNavigationBar.setBarColor(top.color, { bar: 'navigation', style: top.iconStyle });
}

/**
 * Declares the Android navigation bar colour while the caller is mounted. No
 * caller restores a colour itself. A child mounted in the same commit as its parent loses to it, because
 * React runs the child's effects first.
 */
export function useNavigationBarColor(color: string, iconStyle: NavigationBarIconStyle): void {
  const entryRef = useRef<NavigationBarEntry>({ color, iconStyle });

  useEffect(() => {
    const entry = entryRef.current;
    entries.push(entry);
    applyTopEntry();
    return () => {
      const index = entries.indexOf(entry);
      if (index !== -1) {
        entries.splice(index, 1);
      }
      applyTopEntry();
    };
  }, []);

  // Updated in place, so a theme change never lifts a covered screen above the one covering it.
  useEffect(() => {
    const entry = entryRef.current;
    if (entry.color === color && entry.iconStyle === iconStyle) {
      return;
    }
    entry.color = color;
    entry.iconStyle = iconStyle;
    if (entries[entries.length - 1] === entry) {
      applyTopEntry();
    }
  }, [color, iconStyle]);
}
