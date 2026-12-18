import React, { useCallback } from 'react';
import { View, TouchableOpacity, StyleSheet, ViewStyle } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { AquaText } from '../Text/AquaText';
import { spacing } from '../../theme/spacing';
import { AquaIcon } from '../Icon/AquaIcon';
import type { NumpadKey, NumpadKeyType, NumpadLeftAction } from '../../types/numpad';

const BACKSPACE_CHARACTER = '⌫';
/** Always '.', independent of the displayed locale separator — required for parsing */
const INTERNAL_DECIMAL = '.';
const KEYS_PER_ROW = 3;
const KEY_HEIGHT = 56;
const ICON_SIZE = 32;
const DISABLED_ALPHA_HEX = '80'; // 50% opacity

export interface AquaNumpadProps {
  onKeyPress: (key: NumpadKey) => void;
  enabled?: boolean;
  decimalAllowed?: boolean;
  decimalSeparator?: string;
  leftAction?: NumpadLeftAction | null;
  /** Override key text color (defaults to theme.colors.textPrimary) */
  textColor?: string;
  style?: ViewStyle;
}

export const AquaNumpad: React.FC<AquaNumpadProps> = ({
  onKeyPress,
  enabled = true,
  decimalAllowed = true,
  decimalSeparator = INTERNAL_DECIMAL,
  leftAction,
  textColor,
  style,
}) => {
  const { theme } = useAquaTheme();

  const keys: NumpadKey[] = [
    ...Array.from({ length: 9 }, (_, i) => ({
      type: 'number' as NumpadKeyType,
      value: `${i + 1}`,
    })),
    {
      type: 'decimal' as NumpadKeyType,
      value: INTERNAL_DECIMAL,
      displayValue: decimalSeparator,
    },
    {
      type: 'number' as NumpadKeyType,
      value: '0',
    },
    {
      type: 'backspace' as NumpadKeyType,
      value: BACKSPACE_CHARACTER,
    },
  ];

  const handleKeyPress = useCallback(
    (key: NumpadKey) => {
      if (enabled) {
        onKeyPress(key);
      }
    },
    [enabled, onKeyPress],
  );

  const isKeyEnabled = useCallback(
    (key: NumpadKey) => {
      if (!enabled) return false;
      if (key.type === 'decimal' && !decimalAllowed) return false;
      return true;
    },
    [enabled, decimalAllowed],
  );

  const rows = Array.from({ length: keys.length / KEYS_PER_ROW }, (_, rowIndex) =>
    keys.slice(rowIndex * KEYS_PER_ROW, (rowIndex + 1) * KEYS_PER_ROW),
  );

  return (
    <View style={[styles.container, style]}>
      {rows.map((row, rowIndex) => (
        <View key={`row-${rowIndex}`} style={styles.row}>
          {row.map((key, index) => {
            if (key.type === 'decimal' && leftAction !== undefined) {
              return leftAction === null ? (
                <View key="left-action" style={styles.keyContainer} />
              ) : (
                <NumpadActionButton
                  key="left-action"
                  action={leftAction}
                  enabled={leftAction.enabled ?? enabled}
                  color={textColor ?? theme.colors.textPrimary}
                />
              );
            }

            return (
              <NumpadButton
                key={`${key.type}-${key.value}-${index}`}
                numpadKey={key}
                enabled={isKeyEnabled(key)}
                onPress={handleKeyPress}
                theme={theme}
                textColor={textColor}
              />
            );
          })}
        </View>
      ))}
    </View>
  );
};

interface NumpadButtonProps {
  numpadKey: NumpadKey;
  enabled: boolean;
  onPress: (key: NumpadKey) => void;
  theme: ReturnType<typeof useAquaTheme>['theme'];
  textColor?: string;
}

const NumpadButton: React.FC<NumpadButtonProps> = React.memo(
  ({ numpadKey, enabled, onPress, theme, textColor }) => {
    const handlePress = useCallback(() => {
      onPress(numpadKey);
    }, [numpadKey, onPress]);

    const displayText = numpadKey.displayValue ?? numpadKey.value;
    const color = enabled
      ? textColor ?? theme.colors.textPrimary
      : `${textColor ?? theme.colors.textPrimary}${DISABLED_ALPHA_HEX}`;

    return (
      <TouchableOpacity
        style={styles.keyContainer}
        onPress={handlePress}
        disabled={!enabled}
        activeOpacity={0.6}
      >
        <View style={styles.keyContent}>
          {numpadKey.type === 'backspace' ? (
            <AquaIcon.removeLarge color={color} size={ICON_SIZE} />
          ) : (
            <AquaText.h4Medium text={displayText} style={{ color }} />
          )}
        </View>
      </TouchableOpacity>
    );
  },
);

NumpadButton.displayName = 'NumpadButton';

interface NumpadActionButtonProps {
  action: NumpadLeftAction;
  enabled: boolean;
  color: string;
}

const NumpadActionButton: React.FC<NumpadActionButtonProps> = ({ action, enabled, color }) => {
  const keyColor = enabled ? color : `${color}${DISABLED_ALPHA_HEX}`;

  return (
    <TouchableOpacity
      style={styles.keyContainer}
      onPress={action.onPress}
      disabled={!enabled}
      activeOpacity={0.6}
      accessibilityLabel={'icon' in action ? action.accessibilityLabel : undefined}
    >
      <View style={styles.keyContent}>
        {'icon' in action ? (
          action.icon({ color: keyColor, size: ICON_SIZE })
        ) : (
          <AquaText.body1Medium text={action.label} style={{ color: keyColor }} />
        )}
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  container: {
    gap: spacing.s,
  },
  row: {
    flexDirection: 'row',
    gap: spacing.s,
  },
  keyContainer: {
    flex: 1,
    height: KEY_HEIGHT,
  },
  keyContent: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
