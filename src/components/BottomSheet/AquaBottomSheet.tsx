import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  ScrollView,
  StyleSheet,
  Animated,
  Keyboard,
  Platform,
  useWindowDimensions,
  type GestureResponderHandlers,
  type LayoutChangeEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';
import { AquaParagraphLineHeight } from '../../theme/typography';
import { AquaText } from '../Text/AquaText';
import {
  getBottomSheetKeyboardLayout,
  type BottomSheetKeyboardAvoidance,
} from './bottomSheetKeyboardLayout';
import { SheetShell } from '../SheetShell/SheetShell';

const KEYBOARD_ANIM_DURATION = 250;

export type AquaBottomSheetKeyboardAvoidance = BottomSheetKeyboardAvoidance;

export interface AquaBottomSheetProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  keyboardAvoidance?: AquaBottomSheetKeyboardAvoidance;
  scrollableContent?: boolean;
}

export const AquaBottomSheet: React.FC<AquaBottomSheetProps> = ({
  visible,
  onClose,
  title,
  subtitle,
  children,
  footer,
  keyboardAvoidance = 'shift',
  scrollableContent = false,
}) => {
  const { theme } = useAquaTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const keyboardOffset = useRef(new Animated.Value(0)).current;
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const useKeyboardShift = keyboardAvoidance === 'shift';

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const onShow = (e: { endCoordinates: { height: number } }) =>
      setKeyboardHeight(e.endCoordinates.height);
    const onHide = () => setKeyboardHeight(0);

    const sub1 = Keyboard.addListener(showEvent, onShow);
    const sub2 = Keyboard.addListener(hideEvent, onHide);
    return () => {
      sub1.remove();
      sub2.remove();
    };
  }, []);

  const handleViewportLayout = useCallback((e: LayoutChangeEvent) => {
    setViewportHeight(e.nativeEvent.layout.height);
  }, []);

  const layout = getBottomSheetKeyboardLayout({
    viewportHeight: viewportHeight || windowHeight,
    keyboardHeight,
    avoidance: keyboardAvoidance,
    topInset: insets.top,
  });

  useEffect(() => {
    if (!useKeyboardShift) {
      keyboardOffset.setValue(0);
      return;
    }

    Animated.timing(keyboardOffset, {
      toValue: -layout.keyboardOverlap,
      duration: KEYBOARD_ANIM_DURATION,
      useNativeDriver: true,
    }).start();
  }, [layout.keyboardOverlap, keyboardOffset, useKeyboardShift]);

  const handleOpen = () => {
    keyboardOffset.setValue(0);
    setKeyboardHeight(0);
    setViewportHeight(0);
  };

  const titleBlock = title ? (
    <View style={styles.titleContainer}>
      <AquaText.subtitleSemiBold text={title} color={theme.colors.textPrimary} textAlign="center" />
      {subtitle ? (
        <AquaText.body1
          text={subtitle}
          color={theme.colors.textSecondary}
          textAlign="center"
          style={styles.subtitle}
        />
      ) : null}
    </View>
  ) : null;

  // In padding mode, the bottom-anchored sheet grows upward to avoid the keyboard.
  // Apply padding below the footer so it moves above the keyboard too.
  const bottomPadding = insets.bottom + (useKeyboardShift ? 0 : layout.keyboardOverlap);
  const hasFooter = footer != null;

  const renderContent = (panHandlers: GestureResponderHandlers) => (
    <View
      style={[styles.content, { paddingBottom: hasFooter ? 0 : bottomPadding }]}
      {...panHandlers}
    >
      {titleBlock}
      {children}
    </View>
  );

  return (
    <SheetShell
      visible={visible}
      onClose={onClose}
      onOpen={handleOpen}
      offsetY={useKeyboardShift ? keyboardOffset : undefined}
      onViewportLayout={handleViewportLayout}
      style={[
        styles.bottomSheet,
        { backgroundColor: theme.colors.surfaceBackground, maxHeight: layout.maxHeight },
      ]}
    >
      {panHandlers => (
        <>
          {scrollableContent ? (
            <ScrollView
              style={styles.scrollableBody}
              contentContainerStyle={styles.scrollableBodyContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              bounces={false}
              overScrollMode="never"
            >
              {renderContent(panHandlers)}
            </ScrollView>
          ) : (
            renderContent(panHandlers)
          )}

          {hasFooter && (
            <View style={[styles.footer, { paddingBottom: bottomPadding }]}>{footer}</View>
          )}
        </>
      )}
    </SheetShell>
  );
};

const styles = StyleSheet.create({
  bottomSheet: {
    bottom: 0,
    left: 0,
    right: 0,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
  },
  content: {
    paddingTop: 16,
  },
  // Lets the body give up space to the pinned footer once `maxHeight` bites.
  scrollableBody: {
    flexShrink: 1,
  },
  scrollableBodyContent: {
    flexGrow: 1,
  },
  footer: {
    flexShrink: 0,
  },
  titleContainer: {
    paddingTop: spacing.m1,
    paddingHorizontal: spacing.m1,
    marginBottom: spacing.m2,
    rowGap: spacing.s,
  },
  subtitle: {
    lineHeight: AquaParagraphLineHeight.body1,
  },
});
