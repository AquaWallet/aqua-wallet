import React, { useMemo, useRef } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';
import type { AquaTheme } from '../../theme/theme';
import { useAquaTheme } from '../../theme/theme';
import { BackspaceIcon } from '../Icon/AquaIcon';
import { AquaText } from '../Text/AquaText';
import { useDismissKeyboardOnAppActive } from '../../hooks';

export interface MnemonicKeyboardProps {
  onKeyPress: (key: string) => void;
  /** Set of enabled letter keys. If provided, other keys will be dimmed. Backspace is always enabled. */
  enabledKeys?: Set<string>;
}

type KeyType = 'letter' | 'backspace';

interface KeyConfig {
  type: KeyType;
  char?: string;
}
const KEYBOARD_LAYOUT = [
  {
    keys: ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
    padding: 12,
    hasBackspace: false,
  },
  {
    keys: ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
    padding: 32,
    hasBackspace: false,
  },
  {
    keys: ['z', 'x', 'c', 'v', 'b', 'n', 'm'],
    padding: 12,
    hasBackspace: true,
  },
] as const;

const MAX_KEYS_PER_ROW = 10;
const KEY_SPACING = 6;
const ROW_SPACING = 6;
const KEY_HEIGHT = 42;
const ROW_HEIGHT = 46;
const SPECIAL_KEY_EXTRA_WIDTH = 21;
const BACKSPACE_RAPID_INTERVAL = 160;

export const MnemonicKeyboard: React.FC<MnemonicKeyboardProps> = ({ onKeyPress, enabledKeys }) => {
  const { width: screenWidth } = useWindowDimensions();
  const { theme } = useAquaTheme();

  useDismissKeyboardOnAppActive();

  const keyWidth = useMemo(() => {
    const longestRowPadding = 12.0;
    const totalSpacing = MAX_KEYS_PER_ROW * KEY_SPACING;
    const availableWidth = screenWidth - 2 * longestRowPadding - totalSpacing;
    return Math.min(availableWidth / MAX_KEYS_PER_ROW, 35);
  }, [screenWidth]);

  return (
    <GestureHandlerRootView style={styles.container}>
      {KEYBOARD_LAYOUT.map((row, rowIndex) => (
        <KeyboardRow
          key={rowIndex}
          chars={row.keys}
          horizontalPadding={row.padding}
          hasBackspace={row.hasBackspace}
          isLastRow={rowIndex === KEYBOARD_LAYOUT.length - 1}
          onKeyPress={onKeyPress}
          keyWidth={keyWidth}
          theme={theme}
          enabledKeys={enabledKeys}
        />
      ))}
    </GestureHandlerRootView>
  );
};

interface KeyboardRowProps {
  chars: readonly string[];
  horizontalPadding: number;
  hasBackspace: boolean;
  isLastRow: boolean;
  onKeyPress: (key: string) => void;
  keyWidth: number;
  theme: AquaTheme;
  enabledKeys?: Set<string>;
}

const KeyboardRow = React.memo<KeyboardRowProps>(
  ({
    chars,
    horizontalPadding,
    hasBackspace,
    isLastRow,
    onKeyPress,
    keyWidth,
    theme,
    enabledKeys,
  }) => {
    // Build key configuration (only depends on chars and hasBackspace, never changes)
    const keys = useMemo<KeyConfig[]>(
      () => [
        ...chars.map(char => ({ type: 'letter' as const, char })),
        ...(hasBackspace ? [{ type: 'backspace' as const }] : []),
      ],
      [chars, hasBackspace],
    );

    return (
      <View
        style={[
          styles.row,
          {
            paddingHorizontal: horizontalPadding,
            marginBottom: isLastRow ? 0 : ROW_SPACING,
          },
        ]}
      >
        <View style={styles.rowContent}>
          {keys.map((key, index) => {
            const isEnabled: boolean =
              key.type === 'backspace' ||
              (!enabledKeys ? true : key.char ? enabledKeys.has(key.char) : false);

            return (
              <React.Fragment key={key.char ?? 'backspace'}>
                {index > 0 && <View style={styles.separator} />}
                <KeyboardKey
                  keyConfig={key}
                  onPress={onKeyPress}
                  keyWidth={keyWidth}
                  theme={theme}
                  isEnabled={isEnabled}
                />
              </React.Fragment>
            );
          })}
        </View>
      </View>
    );
  },
);

interface KeyboardKeyProps {
  keyConfig: KeyConfig;
  onPress: (key: string) => void;
  keyWidth: number;
  theme: AquaTheme;
  isEnabled: boolean;
}

const KeyboardKey = React.memo<KeyboardKeyProps>(
  ({ keyConfig, onPress, keyWidth, theme, isEnabled }) => {
    const deleteIntervalRef = useRef<NodeJS.Timeout | null>(null);

    const isBackspace = keyConfig.type === 'backspace';
    const displayChar = keyConfig.char;
    const width = isBackspace ? keyWidth + SPECIAL_KEY_EXTRA_WIDTH : keyWidth;

    // Create gesture based on key type
    const composedGesture = useMemo(() => {
      if (isBackspace) {
        return Gesture.Tap()
          .maxDuration(1000)
          .maxDistance(Number.MAX_SAFE_INTEGER) // Allow finger movement
          .shouldCancelWhenOutside(false)
          .onBegin(() => {
            // Check enabled state when gesture fires, not when it's created
            if (!isEnabled) return;

            ReactNativeHapticFeedback.trigger('impactLight', {
              enableVibrateFallback: true,
              ignoreAndroidSystemSettings: false,
            });

            onPress('BACKSPACE');

            deleteIntervalRef.current = setInterval(() => {
              onPress('BACKSPACE');
            }, BACKSPACE_RAPID_INTERVAL);
          })
          .onFinalize(() => {
            // Always stop deletion on release (even if disabled)
            if (deleteIntervalRef.current) {
              clearInterval(deleteIntervalRef.current);
              deleteIntervalRef.current = null;
            }
          })
          .runOnJS(true);
      }

      return Gesture.Tap()
        .maxDuration(10000) // Long enough to never timeout
        .maxDistance(Number.MAX_SAFE_INTEGER) // Allow finger movement
        .shouldCancelWhenOutside(false)
        .onEnd(() => {
          // Check enabled state when gesture fires, not when it's created
          if (!isEnabled) return;

          ReactNativeHapticFeedback.trigger('impactLight', {
            enableVibrateFallback: true,
            ignoreAndroidSystemSettings: false,
          });

          if (displayChar) {
            onPress(displayChar);
          }
        })
        .runOnJS(true);
    }, [isBackspace, isEnabled, displayChar, onPress]);

    return (
      <GestureDetector gesture={composedGesture}>
        <View
          hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
          style={[
            styles.key,
            {
              width,
              backgroundColor: theme.colors.surfacePrimary,
              opacity: isEnabled ? 1 : 0.3,
            },
          ]}
        >
          {isBackspace ? (
            <BackspaceIcon color={theme.colors.textSecondary} size={18} />
          ) : (
            <AquaText.body1
              text={displayChar!}
              color={theme.colors.textSecondary}
              size={22}
              height={26} // Explicit height to prevent clipping of descenders (q, g, y, p, j)
            />
          )}
        </View>
      </GestureDetector>
    );
  },
);

const styles = StyleSheet.create({
  container: {
    paddingTop: 16,
  },
  row: {
    height: ROW_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowContent: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  separator: {
    width: KEY_SPACING,
  },
  key: {
    height: KEY_HEIGHT,
    borderRadius: 6,
    paddingVertical: 2,
    paddingHorizontal: 2,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOpacity: 0.08,
    elevation: 1,
  },
});
