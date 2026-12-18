import { useCallback, useMemo, useRef } from 'react';
import {
  Animated,
  PanResponder,
  type GestureResponderHandlers,
  type LayoutChangeEvent,
} from 'react-native';

const CLOSE_DISTANCE_RATIO = 0.5;
const CLOSE_VELOCITY = 0.7;
const DRAG_SLOP = 10;

interface UseSheetDragDismissOptions {
  slideAnim: Animated.Value;
  onClose: () => void;
  enabled: boolean;
  /** RN's Modal claims unclaimed touch starts, so without this the drag never reaches the sheet. */
  claimTouchStart?: boolean;
  /** The owner's close animation is running on `slideAnim`; any write from here would stop it. */
  closing?: boolean;
}

interface UseSheetDragDismissResult {
  panHandlers: GestureResponderHandlers;
  onSheetLayout: (event: LayoutChangeEvent) => void;
}

export function useSheetDragDismiss({
  slideAnim,
  onClose,
  enabled,
  claimTouchStart = false,
  closing = false,
}: UseSheetDragDismissOptions): UseSheetDragDismissResult {
  const sheetHeightRef = useRef(0);

  // PanResponder is built once, so live values reach it through refs, not closures.
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const claimTouchStartRef = useRef(claimTouchStart);
  claimTouchStartRef.current = claimTouchStart;

  const closingRef = useRef(closing);
  closingRef.current = closing;

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const onSheetLayout = useCallback((event: LayoutChangeEvent) => {
    sheetHeightRef.current = event.nativeEvent.layout.height;
  }, []);

  const panResponder = useMemo(() => {
    const canStart = () => enabledRef.current && !closingRef.current;

    const settleBack = () => {
      if (closingRef.current) return;
      Animated.spring(slideAnim, {
        toValue: 0,
        bounciness: 0,
        useNativeDriver: true,
      }).start();
    };

    return PanResponder.create({
      onStartShouldSetPanResponder: () => claimTouchStartRef.current && canStart(),

      // Must stay non-capture: a capture handler would steal vertical drags from a
      // ScrollView/FlatList inside the sheet and break its scrolling.
      onMoveShouldSetPanResponder: (_event, { dy, dx }) =>
        canStart() && dy > DRAG_SLOP && dy > Math.abs(dx),

      onPanResponderMove: (_event, { dy }) => {
        if (closingRef.current) return;
        slideAnim.setValue(Math.max(0, dy));
      },

      onPanResponderRelease: (_event, { dy, vy }) => {
        if (closingRef.current) return;
        const height = sheetHeightRef.current;

        if (vy > CLOSE_VELOCITY || (height > 0 && dy > height * CLOSE_DISTANCE_RATIO)) {
          onCloseRef.current();
          requestAnimationFrame(settleBack);
          return;
        }

        settleBack();
      },

      onPanResponderTerminate: settleBack,
    });
  }, [slideAnim]);

  return { panHandlers: panResponder.panHandlers, onSheetLayout };
}
