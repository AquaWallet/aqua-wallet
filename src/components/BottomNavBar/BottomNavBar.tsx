import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Pressable,
  StyleSheet,
  Platform,
  TouchableOpacity,
  type ViewProps,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAquaTheme } from '../../theme/theme';
import { directionStyle } from '../../theme/rtl';
import { useIsRTL } from '../../i18n/useIsRTL';
import { glassSurfaceShadow } from '../../theme/shadow';
import { spacing } from '../../theme/spacing';
import { AquaText } from '../Text/AquaText';
import { AquaGlassBackdrop } from '../Surface/GlassBackdrop';

const PILL_HEIGHT = 64;
const PILL_RADIUS = 32;
const PILL_BORDER_WIDTH = 1;
const PILL_CONTENT_INSET = spacing.xs - PILL_BORDER_WIDTH;
const ITEM_GAP = spacing.xs;
const ITEM_RADIUS = 28;
const INDICATOR_HEIGHT = PILL_HEIGHT - 2 * (PILL_BORDER_WIDTH + PILL_CONTENT_INSET);
const HOME_INDICATOR_BOTTOM_GAP = 21;
const GESTURE_NAV_MAX_INSET = 24;
const DRAG_ACTIVATION_OFFSET = 10;

const STANDARD_EASING = Easing.bezier(0.4, 0, 0.6, 1);
const INDICATOR_MOVE = { duration: 350, easing: Easing.bezier(0.3, 0, 0.2, 1) };
const INDICATOR_STRETCH_IN = { duration: 133, easing: STANDARD_EASING };
const INDICATOR_STRETCH_OUT = { duration: 217, easing: Easing.bezier(0.2, 0, 0.2, 1) };
const INDICATOR_STRETCH_WIDTH = 0.3;
const INDICATOR_SQUASH_HEIGHT = 0.04;
const ICON_FADE = { duration: 200, easing: STANDARD_EASING };
const ICON_FADE_IN_DELAY = 150;
const INACTIVE_ICON_OPACITY = 0.5;
const ICON_PRESS_SCALE = 0.92;
const ICON_PRESS_IN = { duration: 83, easing: STANDARD_EASING };
const ICON_PRESS_OUT = { duration: 167, easing: STANDARD_EASING };

const useNavBarBottomGap = () => {
  const { bottom } = useSafeAreaInsets();
  const isButtonNav = Platform.OS === 'android' && bottom > GESTURE_NAV_MAX_INSET;
  return isButtonNav ? bottom + spacing.s : HOME_INDICATOR_BOTTOM_GAP;
};

export const useNavBarContentInset = () => PILL_HEIGHT + useNavBarBottomGap() + spacing.m1;

export interface AquaNavBarItemConfig {
  label: string;
  icon: (color: string, size: number) => React.ReactNode;
  isSelected: boolean;
  onTap: () => void;
}

export interface AquaNavBarProps {
  items: AquaNavBarItemConfig[];
}

export const AquaNavBar: React.FC<AquaNavBarProps> = ({ items }) => {
  const { theme } = useAquaTheme();
  const isRTL = useIsRTL();
  const [rowWidth, setRowWidth] = useState(0);
  const [dragReleaseCount, setDragReleaseCount] = useState(0);
  const isIndicatorPlaced = useRef(false);
  const indicatorOffset = useSharedValue(0);
  const indicatorStretch = useSharedValue(0);

  const selectedIndex = items.findIndex(item => item.isSelected);
  const visualIndex = isRTL ? items.length - 1 - selectedIndex : selectedIndex;
  const itemWidth = (rowWidth - ITEM_GAP * (items.length - 1)) / items.length;
  const itemStride = itemWidth + ITEM_GAP;
  const targetOffset = visualIndex * itemStride;
  const maxOffset = (items.length - 1) * itemStride;
  const hasIndicator = rowWidth > 0 && selectedIndex >= 0;

  // A release only requests a tab; the indicator then follows whatever is actually selected,
  // since onTap may open another screen instead of switching (Marketplace without a region).
  const handleDragRelease = (releasedVisualIndex: number | null) => {
    if (releasedVisualIndex !== null) {
      const item = items[isRTL ? items.length - 1 - releasedVisualIndex : releasedVisualIndex];
      if (!item.isSelected) {
        item.onTap();
      }
    }
    setDragReleaseCount(count => count + 1);
  };

  const offsetUnderFinger = (x: number) => {
    'worklet';
    return Math.min(Math.max(x - spacing.xs - itemWidth / 2, 0), maxOffset);
  };

  const dragGesture = Gesture.Pan()
    .enabled(hasIndicator)
    .activeOffsetX([-DRAG_ACTIVATION_OFFSET, DRAG_ACTIVATION_OFFSET])
    .onStart(() => {
      indicatorStretch.value = withTiming(0, INDICATOR_STRETCH_OUT);
    })
    .onUpdate(event => {
      indicatorOffset.value = offsetUnderFinger(event.x);
    })
    .onEnd((event, success) => {
      const releasedVisualIndex = success
        ? Math.round(offsetUnderFinger(event.x) / itemStride)
        : null;
      scheduleOnRN(handleDragRelease, releasedVisualIndex);
    });

  useEffect(() => {
    if (!hasIndicator) {
      isIndicatorPlaced.current = false;
      return;
    }
    if (!isIndicatorPlaced.current) {
      isIndicatorPlaced.current = true;
      indicatorOffset.value = targetOffset;
      return;
    }
    const stretch = Math.min(Math.abs(targetOffset - indicatorOffset.value) / itemStride, 1);
    indicatorOffset.value = withTiming(targetOffset, INDICATOR_MOVE);
    indicatorStretch.value = withSequence(
      withTiming(stretch, INDICATOR_STRETCH_IN),
      withTiming(0, INDICATOR_STRETCH_OUT),
    );
  }, [hasIndicator, targetOffset, itemStride, dragReleaseCount, indicatorOffset, indicatorStretch]);

  const indicatorStyle = useAnimatedStyle(() => {
    const width = itemWidth * (1 + INDICATOR_STRETCH_WIDTH * indicatorStretch.value);
    const squash = 1 - INDICATOR_SQUASH_HEIGHT * indicatorStretch.value;
    const verticalInset = PILL_CONTENT_INSET + (INDICATOR_HEIGHT * (1 - squash)) / 2;
    const left = indicatorOffset.value - (width - itemWidth) / 2;
    return {
      width,
      top: verticalInset,
      bottom: verticalInset,
      borderRadius: ITEM_RADIUS * squash,
      transform: [{ translateX: Math.min(Math.max(left, 0), rowWidth - width) }],
    };
  });

  return (
    <GestureDetector gesture={dragGesture}>
      <GlassPill>
        {hasIndicator && (
          <Animated.View
            style={[
              styles.indicator,
              { backgroundColor: theme.colors.surfaceTertiary },
              indicatorStyle,
            ]}
          />
        )}
        <View
          style={[styles.itemsContainer, directionStyle(isRTL)]}
          onLayout={event => setRowWidth(event.nativeEvent.layout.width)}
        >
          {items.map((item, index) => (
            <AquaNavBarItem key={index} {...item} />
          ))}
        </View>
      </GlassPill>
    </GestureDetector>
  );
};

interface GlassPillProps extends Pick<ViewProps, 'collapsable'> {
  children: React.ReactNode;
  ref?: React.Ref<React.ComponentRef<typeof View>>;
}

const GlassPill: React.FC<GlassPillProps> = ({ children, ref, collapsable }) => {
  const { theme } = useAquaTheme();
  const bottomGap = useNavBarBottomGap();

  return (
    <View
      ref={ref}
      collapsable={collapsable}
      style={[
        styles.container,
        glassSurfaceShadow,
        { bottom: bottomGap, borderColor: theme.colors.surfaceBorderSecondary },
      ]}
    >
      <AquaGlassBackdrop borderRadius={PILL_RADIUS - PILL_BORDER_WIDTH} />
      {children}
    </View>
  );
};

export interface AquaSubScreenNavBarItemConfig {
  label: string;
  icon: (color: string, size: number) => React.ReactNode;
  onTap: () => void;
}

export interface AquaSubScreenNavBarProps {
  items: AquaSubScreenNavBarItemConfig[];
}

export const AquaSubScreenNavBar: React.FC<AquaSubScreenNavBarProps> = ({ items }) => {
  const { theme } = useAquaTheme();
  const isRTL = useIsRTL();

  return (
    <GlassPill>
      <View style={[styles.itemsContainer, directionStyle(isRTL)]}>
        {items.map(item => (
          <TouchableOpacity
            key={item.label}
            style={styles.subScreenItem}
            onPress={item.onTap}
            accessibilityRole="button"
            accessibilityLabel={item.label}
          >
            {item.icon(theme.colors.textPrimary, 24)}
            <AquaText.caption2SemiBold text={item.label} />
          </TouchableOpacity>
        ))}
      </View>
    </GlassPill>
  );
};

export interface AquaNavBarItemProps {
  label: string;
  icon: (color: string, size: number) => React.ReactNode;
  isSelected: boolean;
  onTap: () => void;
}

const AquaNavBarItem: React.FC<AquaNavBarItemProps> = ({ label, icon, isSelected, onTap }) => {
  const { theme } = useAquaTheme();
  const iconOpacity = useSharedValue(isSelected ? 1 : INACTIVE_ICON_OPACITY);
  const iconScale = useSharedValue(1);

  useEffect(() => {
    iconOpacity.value = isSelected
      ? withDelay(ICON_FADE_IN_DELAY, withTiming(1, ICON_FADE))
      : withTiming(INACTIVE_ICON_OPACITY, ICON_FADE);
  }, [isSelected, iconOpacity]);

  const iconStyle = useAnimatedStyle(() => ({
    opacity: iconOpacity.value,
    transform: [{ scale: iconScale.value }],
  }));

  return (
    <Pressable
      style={styles.navItem}
      onPress={onTap}
      onPressIn={() => {
        iconScale.value = withTiming(ICON_PRESS_SCALE, ICON_PRESS_IN);
      }}
      onPressOut={() => {
        iconScale.value = withTiming(1, ICON_PRESS_OUT);
      }}
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: isSelected }}
    >
      <Animated.View style={[styles.iconContainer, iconStyle]}>
        {icon(theme.colors.textPrimary, 24)}
      </Animated.View>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: spacing.m1,
    right: spacing.m1,
    height: PILL_HEIGHT,
    padding: PILL_CONTENT_INSET,
    borderWidth: PILL_BORDER_WIDTH,
    borderRadius: PILL_RADIUS,
  },
  indicator: {
    position: 'absolute',
    left: PILL_CONTENT_INSET,
  },
  itemsContainer: {
    flex: 1,
    flexDirection: 'row',
    columnGap: ITEM_GAP,
  },
  navItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subScreenItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    rowGap: spacing.xs,
  },
  iconContainer: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
