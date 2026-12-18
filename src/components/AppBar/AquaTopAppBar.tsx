import React from 'react';
import { View, TouchableOpacity, StyleSheet, ViewStyle, Platform } from 'react-native';
import { BlurView } from '@react-native-community/blur';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppNavigation } from '../../navigation/useAppNavigation';
import { AquaText } from '../Text/AquaText';
import { AquaIcon } from '../Icon';
import { useAquaTheme } from '../../theme/theme';
import { useDirectionStyle } from '../../theme/rtl';
import { withRgbaAlpha } from '../../theme/colors';
import { spacing } from '../../theme/spacing';

const AQUA_TOP_APP_BAR_HEIGHT = 56;

export const useAquaTopAppBarHeight = () => AQUA_TOP_APP_BAR_HEIGHT + useSafeAreaInsets().top;

export const AQUA_TOP_APP_BAR_CONTENT_TOP = spacing.m1;

/** Keeps a screen-centered title clear of the back button and the action cluster. */
const CENTERED_TITLE_SIDE_INSET = 80;

export interface AquaTopAppBarProps {
  title?: string;
  showBackButton?: boolean;
  showCloseButton?: boolean;
  onBackPressed?: () => void;
  onClose?: () => void;
  transparent?: boolean;
  blurBackground?: boolean;
  scrollOffset?: SharedValue<number>;
  leftAction?: React.ReactNode;
  actions?: React.ReactNode[];
  iconSize?: number;
  style?: ViewStyle;
}

export const AquaTopAppBar: React.FC<AquaTopAppBarProps> = ({
  title = '',
  showBackButton = true,
  showCloseButton = true,
  onBackPressed,
  onClose,
  transparent = false,
  blurBackground = false,
  scrollOffset,
  leftAction,
  actions = [],
  iconSize = 24,
  style,
}) => {
  const { theme } = useAquaTheme();
  const insets = useSafeAreaInsets();
  const height = useAquaTopAppBarHeight();
  const navigation = useAppNavigation();
  const shouldShowCloseButton = showCloseButton && navigation.canGoBack();
  const handleClose = onClose ?? (() => navigation.popToTop());
  const showsBackdrop = blurBackground && !transparent;
  const backdropStyle = useAnimatedStyle(() => ({
    opacity: scrollOffset
      ? interpolate(
          scrollOffset.value,
          [0, AQUA_TOP_APP_BAR_CONTENT_TOP],
          [0, 1],
          Extrapolation.CLAMP,
        )
      : 1,
  }));

  return (
    <View
      style={[
        styles.container,
        showsBackdrop && styles.clipped,
        useDirectionStyle(),
        {
          backgroundColor:
            transparent || showsBackdrop ? 'transparent' : theme.colors.glassBackground,
          height,
          paddingTop: insets.top + spacing.m1,
        },
        style,
      ]}
    >
      {showsBackdrop && (
        <>
          <Animated.View collapsable={false} style={[StyleSheet.absoluteFill, backdropStyle]}>
            {Platform.OS === 'ios' ? (
              <BlurView
                blurType={
                  theme.type === 'dark' ? 'ultraThinMaterialDark' : 'ultraThinMaterialLight'
                }
                blurAmount={10}
                style={StyleSheet.absoluteFill}
              />
            ) : (
              <View
                style={[
                  StyleSheet.absoluteFill,
                  { backgroundColor: withRgbaAlpha(theme.colors.glassBackground, 0.8) },
                ]}
              />
            )}
          </Animated.View>
          <View
            style={[StyleSheet.absoluteFill, { backgroundColor: theme.colors.glassBackground }]}
          />
        </>
      )}
      <View style={styles.content}>
        {showBackButton ? (
          <TouchableOpacity onPress={onBackPressed} style={styles.backButton}>
            <AquaIcon.chevronBack
              size={iconSize}
              color={transparent ? theme.colors.textInverse : theme.colors.textPrimary}
            />
          </TouchableOpacity>
        ) : leftAction ? (
          leftAction
        ) : (
          <View style={styles.spacer} />
        )}

        {actions.length > 0 || shouldShowCloseButton ? (
          <View style={styles.rightSide}>
            {actions.map((action, index) => (
              <View key={index}>{action}</View>
            ))}
            {shouldShowCloseButton && (
              <TouchableOpacity onPress={handleClose} style={styles.closeButton}>
                <AquaIcon.close
                  size={iconSize}
                  color={transparent ? theme.colors.textInverse : theme.colors.textPrimary}
                />
              </TouchableOpacity>
            )}
          </View>
        ) : (
          <View style={styles.spacer} />
        )}

        {title ? (
          <View style={styles.centeredTitle} pointerEvents="none">
            <AquaText.subtitleSemiBold text={title} style={styles.title} numberOfLines={1} />
          </View>
        ) : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    borderBottomLeftRadius: 8,
    borderBottomRightRadius: 8,
  },
  clipped: {
    overflow: 'hidden',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingBottom: spacing.m1,
    minHeight: 40,
  },
  backButton: {
    padding: spacing.xs,
    marginStart: -spacing.xs,
    marginVertical: -spacing.xs,
  },
  spacer: {
    width: 24,
  },
  title: {
    alignSelf: 'stretch',
    textAlign: 'center',
  },
  centeredTitle: {
    position: 'absolute',
    top: 0,
    // Matches content's paddingBottom so the title centers on the same band as the controls.
    bottom: spacing.m1,
    left: 0,
    right: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: CENTERED_TITLE_SIDE_INSET,
  },
  rightSide: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.s,
  },
  closeButton: {
    padding: spacing.xs,
    marginEnd: -spacing.xs,
    marginVertical: -spacing.xs,
  },
});
