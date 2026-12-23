import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context';
import { AquaModalSheet } from '../../components';
import { useAfterHidden } from '../../hooks/useAfterHidden';
import { useTranslation } from '../../services';
import { useAquaTheme } from '../../theme/theme';
import { useIsAppLocked } from '../AppLockContext';
import { appSheetContent, type AppSheet } from './appSheets';
import {
  AppSheetContext,
  TransitionReporterContext,
  type ReportTransition,
  type ShowOptions,
} from './appSheetContext';

// Covers a navigation that emits no transition event.
const TRANSITION_FALLBACK_MS = 1500;

interface AppSheetProviderProps {
  children: React.ReactNode;
}

export const AppSheetProvider: React.FC<AppSheetProviderProps> = ({ children }) => {
  const { t } = useTranslation();
  const { theme } = useAquaTheme();
  const [queue, setQueue] = useState<AppSheet[]>([]);
  const [current, setCurrent] = useState<AppSheet | null>(null);
  const [isVisible, setIsVisible] = useState(false);
  const [isNavigating, setIsNavigating] = useState(false);
  const [navigationCount, setNavigationCount] = useState(0);
  const transitionRouteKeyRef = useRef<string | null>(null);
  // Read by show(), which must not change identity with every sheet.
  const currentTypeRef = useRef<AppSheet['type'] | null>(null);
  const { afterHidden, onHidden } = useAfterHidden();
  const isAppLocked = useIsAppLocked();

  const navigate = useCallback((go: () => void) => {
    transitionRouteKeyRef.current = null;
    setIsNavigating(true);
    // Restarts the fallback when a navigation starts during another.
    setNavigationCount(count => count + 1);
    go();
  }, []);

  const show = useCallback(
    (sheet: AppSheet, { after }: ShowOptions = {}) => {
      // A repeated request, e.g. a double tap, must not show the same sheet twice.
      if (sheet.type !== currentTypeRef.current) {
        setQueue(queued => (queued.some(q => q.type === sheet.type) ? queued : [...queued, sheet]));
      }
      if (after) navigate(after);
    },
    [navigate],
  );

  // A pop also emits a stray end for the leaving screen, so only the end of the screen that
  // started arriving counts.
  const reportTransition = useCallback<ReportTransition>(({ routeKey, phase, closing }) => {
    if (closing) return;
    if (phase === 'start') {
      transitionRouteKeyRef.current = routeKey;
      setIsNavigating(true);
      // The screen can take a second to mount before it starts moving; the fallback counts from here.
      setNavigationCount(count => count + 1);
    } else if (routeKey === transitionRouteKeyRef.current) {
      transitionRouteKeyRef.current = null;
      setIsNavigating(false);
    }
  }, []);

  useEffect(() => {
    if (!isNavigating) return;
    const fallback = setTimeout(() => setIsNavigating(false), TRANSITION_FALLBACK_MS);
    return () => clearTimeout(fallback);
  }, [isNavigating, navigationCount]);

  // A sheet opening mid-transition leaves Android's screen faded or undrawn. One opening while
  // locked, e.g. a swap that finished in the background, lands above the lock cover on Android.
  useEffect(() => {
    if (current !== null || isNavigating || isAppLocked || queue.length === 0) return;
    const [next, ...rest] = queue;
    setQueue(rest);
    currentTypeRef.current = next.type;
    setCurrent(next);
    setIsVisible(true);
  }, [current, isNavigating, isAppLocked, queue]);

  const close = (action?: () => void) => {
    if (action) afterHidden(() => navigate(action));
    setIsVisible(false);
  };

  const handleHidden = () => {
    currentTypeRef.current = null;
    setCurrent(null);
    onHidden();
  };

  const isIdle = current === null && queue.length === 0;
  const value = useMemo(() => ({ show, isIdle }), [show, isIdle]);
  const content = current === null ? null : appSheetContent(current, { t, theme });
  const secondary = content?.secondary;

  return (
    <TransitionReporterContext.Provider value={reportTransition}>
      <AppSheetContext.Provider value={value}>
        {children}
        {content && (
          // Insets otherwise exist only inside the navigator; this covers the window so they match.
          <SafeAreaProvider
            initialMetrics={initialWindowMetrics}
            style={StyleSheet.absoluteFill}
            pointerEvents="box-none"
          >
            <AquaModalSheet
              visible={isVisible}
              onClose={() => close()}
              onHidden={handleHidden}
              title={content.title}
              message={content.message}
              expandableDetails={content.expandableDetails}
              icon={content.icon}
              iconVariant={content.iconVariant}
              illustration={content.illustration}
              primaryButtonText={content.primary.text}
              onPrimaryButtonPress={() => close(content.primary.action)}
              secondaryButtonText={secondary?.text}
              onSecondaryButtonPress={secondary ? () => close(secondary.action) : undefined}
            />
          </SafeAreaProvider>
        )}
      </AppSheetContext.Provider>
    </TransitionReporterContext.Provider>
  );
};
