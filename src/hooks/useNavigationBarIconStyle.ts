import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import SystemNavigationBar from 'react-native-system-navigation-bar';

/** Colour of the bar's buttons, not of the bar: `'dark'` for a light background. */
export type NavigationBarIconStyle = 'light' | 'dark';

interface NavigationBarEntry {
  iconStyle: NavigationBarIconStyle;
}

const ANDROID_10_SDK = 29;

const entries: NavigationBarEntry[] = [];

function applyTopEntry(): void {
  const top = entries[entries.length - 1];
  if (Platform.OS !== 'android' || top === undefined) {
    return;
  }
  // 'navigation' only: the status bar's icons belong to each screen's <StatusBar>.
  if (Platform.Version < ANDROID_10_SDK) {
    // React Native makes the bar transparent from Android 10 only. Below that it draws a scrim that
    // can be as light as the icons, and setBarColor is the only call that clears it.
    SystemNavigationBar.setBarColor('transparent', { bar: 'navigation', style: top.iconStyle });
    return;
  }
  SystemNavigationBar.setBarStyle(top.iconStyle, 'navigation');
}

/**
 * Declares the Android navigation bar's icon style while the caller is mounted; the bar itself is
 * transparent, so its background is the screen's own. No caller restores a style itself. A child
 * mounted in the same commit as its parent loses to it, because React runs the child's effects first.
 */
export function useNavigationBarIconStyle(iconStyle: NavigationBarIconStyle): void {
  const entryRef = useRef<NavigationBarEntry>({ iconStyle });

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
    if (entry.iconStyle === iconStyle) {
      return;
    }
    entry.iconStyle = iconStyle;
    if (entries[entries.length - 1] === entry) {
      applyTopEntry();
    }
  }, [iconStyle]);
}
