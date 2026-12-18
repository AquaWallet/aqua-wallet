import React from 'react';
import {
  Animated,
  Modal,
  StyleSheet,
  View,
  type GestureResponderHandlers,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { useSheetPresentation } from '../../hooks';
import { SheetBackdrop } from '../SheetBackdrop/SheetBackdrop';

interface SheetShellProps {
  visible: boolean;
  onClose: () => void;
  dismissible?: boolean;
  claimTouchStart?: boolean;
  onOpen?: () => void;
  onHidden?: () => void;
  style?: StyleProp<ViewStyle>;
  offsetY?: Animated.Value;
  /** Measures the modal window, which is what the sheet is laid out in. */
  onViewportLayout?: (event: LayoutChangeEvent) => void;
  children: (panHandlers: GestureResponderHandlers) => React.ReactNode;
}

export const SheetShell: React.FC<SheetShellProps> = ({
  visible,
  onClose,
  dismissible,
  claimTouchStart,
  onOpen,
  onHidden,
  style,
  offsetY,
  onViewportLayout,
  children,
}) => {
  const { theme } = useAquaTheme();
  const { isModalVisible, slideAnim, opacityAnim, dismiss, panHandlers, onSheetLayout } =
    useSheetPresentation({ visible, onClose, dismissible, claimTouchStart, onOpen, onHidden });

  const transform = offsetY
    ? [{ translateY: slideAnim }, { translateY: offsetY }]
    : [{ translateY: slideAnim }];

  return (
    <Modal
      visible={isModalVisible}
      transparent
      animationType="none"
      onRequestClose={dismiss}
      statusBarTranslucent
    >
      {onViewportLayout && (
        <View style={StyleSheet.absoluteFill} pointerEvents="none" onLayout={onViewportLayout} />
      )}

      <SheetBackdrop opacity={opacityAnim} onPress={dismiss} />

      {/* `box-none`: whatever the content does not absorb falls through to the
          backdrop and closes the sheet, so every part of it must be a touch target. */}
      <Animated.View
        style={[styles.sheet, theme.boxShadow, style, { transform }]}
        pointerEvents="box-none"
        onLayout={onSheetLayout}
      >
        {children(panHandlers)}
      </Animated.View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  sheet: {
    position: 'absolute',
    overflow: 'hidden',
  },
});
