import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  useWindowDimensions,
  type GestureResponderHandlers,
  type LayoutChangeEvent,
} from 'react-native';
import { useLatestRef } from './useLatestRef';
import { useSheetDragDismiss } from './useSheetDragDismiss';

const ANIMATION_DURATION = 300;

interface UseSheetPresentationOptions {
  visible: boolean;
  onClose: () => void;
  dismissible?: boolean;
  claimTouchStart?: boolean;
  onOpen?: () => void;
  onHidden?: () => void;
}

interface UseSheetPresentationResult {
  isModalVisible: boolean;
  slideAnim: Animated.Value;
  opacityAnim: Animated.Value;
  dismiss: () => void;
  panHandlers: GestureResponderHandlers;
  onSheetLayout: (event: LayoutChangeEvent) => void;
}

export function useSheetPresentation({
  visible,
  onClose,
  dismissible = true,
  claimTouchStart = false,
  onOpen,
  onHidden,
}: UseSheetPresentationOptions): UseSheetPresentationResult {
  const { height: windowHeight } = useWindowDimensions();
  const windowHeightRef = useLatestRef(windowHeight);
  const onOpenRef = useLatestRef(onOpen);
  const onHiddenRef = useLatestRef(onHidden);

  const slideAnim = useRef(new Animated.Value(windowHeight)).current;
  const opacityAnim = useRef(new Animated.Value(0)).current;
  const wasShownRef = useRef(false);
  const [isModalVisible, setIsModalVisible] = useState(visible);

  useEffect(() => {
    let isMounted = true;

    if (visible) {
      wasShownRef.current = true;
      onOpenRef.current?.();
      slideAnim.setValue(windowHeightRef.current);
      opacityAnim.setValue(0);
      setIsModalVisible(true);

      // A drag's settle-back spring can take over `slideAnim` mid-open; the fade must still finish.
      Animated.parallel(
        [
          Animated.timing(slideAnim, {
            toValue: 0,
            duration: ANIMATION_DURATION,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.timing(opacityAnim, {
            toValue: 1,
            duration: ANIMATION_DURATION,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
        ],
        { stopTogether: false },
      ).start();
    } else if (wasShownRef.current) {
      Animated.parallel([
        Animated.timing(slideAnim, {
          toValue: windowHeightRef.current,
          duration: ANIMATION_DURATION,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(opacityAnim, {
          toValue: 0,
          duration: ANIMATION_DURATION,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        if (finished && isMounted) {
          wasShownRef.current = false;
          setIsModalVisible(false);
        }
      });
    }

    return () => {
      isMounted = false;
    };
  }, [visible, slideAnim, opacityAnim, windowHeightRef, onOpenRef]);

  const wasModalVisibleRef = useRef(isModalVisible);
  useEffect(() => {
    if (wasModalVisibleRef.current && !isModalVisible) onHiddenRef.current?.();
    wasModalVisibleRef.current = isModalVisible;
  }, [isModalVisible, onHiddenRef]);

  const dismiss = () => {
    if (dismissible) onClose();
  };

  const { panHandlers, onSheetLayout } = useSheetDragDismiss({
    slideAnim,
    onClose,
    enabled: dismissible,
    claimTouchStart,
    closing: !visible,
  });

  return { isModalVisible, slideAnim, opacityAnim, dismiss, panHandlers, onSheetLayout };
}
