import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import ReanimatedSwipeable, {
  type SwipeableMethods,
} from 'react-native-gesture-handler/ReanimatedSwipeable';
import { useAquaTheme } from '../../theme/theme';

const ACTION_WIDTH = 72;
export interface AquaSwipeableRowProps {
  children: React.ReactNode;
  actionIcon: React.ReactNode;
  deleteLabel: string;
  onDelete: () => void;
  enabled?: boolean;
  accessibilityLabel?: string;
  onPress?: () => void;
}

/** Swiping reveals the action; deleting always requires a separate tap or accessibility action. */
export const AquaSwipeableRow: React.FC<AquaSwipeableRowProps> = ({
  children,
  actionIcon,
  deleteLabel,
  onDelete,
  enabled = true,
  accessibilityLabel,
  onPress,
}) => {
  const { theme } = useAquaTheme();
  const swipeable = useRef<SwipeableMethods>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!enabled) {
      swipeable.current?.reset();
      setOpen(false);
    }
  }, [enabled]);
  return (
    <ReanimatedSwipeable
      ref={swipeable}
      enabled={enabled}
      rightThreshold={ACTION_WIDTH / 2}
      overshootRight={false}
      containerStyle={styles.container}
      onSwipeableOpen={() => setOpen(true)}
      onSwipeableClose={() => setOpen(false)}
      renderRightActions={() => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={deleteLabel}
          accessibilityElementsHidden={!open}
          importantForAccessibility={open ? 'yes' : 'no-hide-descendants'}
          disabled={!enabled || !open}
          onPress={() => {
            swipeable.current?.close();
            setOpen(false);
            onDelete();
          }}
          style={[styles.action, { backgroundColor: theme.colors.surfaceBorderSecondary }]}
        >
          {actionIcon}
        </Pressable>
      )}
    >
      <View
        accessible
        accessibilityRole={onPress ? 'button' : undefined}
        accessibilityLabel={accessibilityLabel}
        onAccessibilityTap={onPress}
        accessibilityActions={enabled ? [{ name: 'delete', label: deleteLabel }] : []}
        onAccessibilityAction={event => {
          if (enabled && event.nativeEvent.actionName === 'delete') onDelete();
          if (event.nativeEvent.actionName === 'activate') onPress?.();
        }}
      >
        {children}
      </View>
    </ReanimatedSwipeable>
  );
};
const styles = StyleSheet.create({
  container: { overflow: 'hidden' },
  action: {
    width: ACTION_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
