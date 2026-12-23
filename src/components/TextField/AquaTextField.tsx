import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  ScrollView,
  Animated,
  StyleSheet,
  ViewStyle,
  TextStyle,
  TextInputProps,
  TouchableOpacity,
  Platform,
  type TextInputInstance,
  type ScrollViewInstance,
} from 'react-native';
import { AquaText } from '../Text/AquaText';
import { AquaColoredText, ColoredTextType } from '../ColoredText/AquaColoredText';
import { CloseIcon } from '../Icon/AquaIcon';
import { useAquaTheme } from '../../theme/theme';
import { AquaTypography } from '../../theme/typography';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../utils/fontScale';
import { useDebouncedTimer } from '../../hooks/useDebouncedTimer';
import { useLatestRef } from '../../hooks/useLatestRef';

const TEXT_FIELD_HEIGHT = 56;
const LINE_HEIGHT = 24;
const PADDING = 16;
const LABEL_TOP_POSITION_ACTIVE = 12;
const LABEL_TOP_POSITION_INACTIVE = 16;
const LABEL_OFFSET_ACTIVE = 16;
const BORDER_RADIUS = 8;
const ANIMATION_DURATION = 200;
const SUFFIX_CURSOR_GAP = 4;
const ASSISTIVE_TEXT_GAP = 8;

export interface AquaTextFieldProps extends Omit<TextInputProps, 'style'> {
  label?: string;
  value?: string;
  onChangeText?: (text: string) => void;
  trailingIcon?: React.ReactNode;
  onTrailingTap?: () => void;
  trailingSuffix?: string;
  obscureText?: boolean;
  assistiveText?: string;
  assistiveTextColor?: string;
  labelTextColor?: string;
  error?: boolean;
  enabled?: boolean;
  forceFocus?: boolean;
  transparentBorder?: boolean;
  maxLength?: number;
  showCounter?: boolean;
  showClearInputButton?: boolean;
  counterTextColor?: string;
  debounceTime?: number;
  style?: ViewStyle;
  inputStyle?: TextStyle;
  minLines?: number;
  maxLines?: number;
  /** When set to a value other than DEFAULT, overlays colored text on top of TextInput */
  coloredTextType?: ColoredTextType;
  growToContent?: boolean;
}

export const AquaTextField: React.FC<AquaTextFieldProps> = ({
  label,
  value = '',
  onChangeText,
  trailingIcon,
  onTrailingTap,
  trailingSuffix,
  obscureText = false,
  assistiveText,
  assistiveTextColor,
  labelTextColor,
  error = false,
  enabled = true,
  forceFocus = false,
  transparentBorder = false,
  maxLength,
  showCounter = false,
  showClearInputButton = false,
  counterTextColor,
  debounceTime = 500,
  style,
  inputStyle,
  minLines = 1,
  maxLines = 1,
  coloredTextType = ColoredTextType.DEFAULT,
  growToContent = false,
  onFocus: onFocusProp,
  onBlur: onBlurProp,
  ...textInputProps
}) => {
  const { theme } = useAquaTheme();
  const [isFocused, setIsFocused] = useState(forceFocus);
  // internalValue decouples fast user typing from the debounced parent state. The TextInput always
  // shows internalValue; onChangeText fires to the parent only after the debounce settles.
  const [internalValue, setInternalValue] = useState(value);
  const [currentLength, setCurrentLength] = useState(value.length);
  const [contentHeight, setContentHeight] = useState(0);
  const labelAnimation = useRef(new Animated.Value(value ? 1 : 0)).current;
  const inputRef = useRef<TextInputInstance>(null);
  const debounceTimer = useDebouncedTimer();
  // Text not yet sent to the parent; while set, the stale parent value must not overwrite it.
  const pendingTextRef = useRef<string | null>(null);
  const onChangeTextRef = useLatestRef(onChangeText);

  const hasText = internalValue.length > 0;
  const isActive = isFocused || hasText;
  const isMultiline = textInputProps.multiline === true || maxLines > 1 || minLines > 1;
  // When coloredTextType is active we render a transparent TextInput (cursor/interaction only) and
  // overlay AquaColoredText on top — TextInput can't color individual characters.
  const isColoredOverlay = coloredTextType !== ColoredTextType.DEFAULT && hasText && !obscureText;
  // Same overlay strategy for the suffix: hidden TextInput + visible Text row (value + suffix).
  const usesSuffixOverlay = trailingSuffix != null && !obscureText;
  const hideSuffixInputText = usesSuffixOverlay && hasText;
  const suffixScrollRef = useRef<ScrollViewInstance>(null);
  // Measured width of the rendered suffix label — used to reserve paddingRight on the TextInput so
  // the cursor can never scroll past where the suffix starts.
  const [measuredSuffixWidth, setMeasuredSuffixWidth] = useState(0);
  // Becomes true after the first overlay layout fires with a correct transform applied.
  // The overlay stays hidden until then to avoid a visible snap on first type.
  const [suffixOverlayReady, setSuffixOverlayReady] = useState(false);

  useEffect(() => {
    Animated.timing(labelAnimation, {
      toValue: isActive ? 1 : 0,
      duration: ANIMATION_DURATION,
      useNativeDriver: false,
    }).start();
  }, [isActive]);

  // Sync parent-controlled value into internalValue, but only when no debounce is in flight.
  // Without the guard, a parent re-render mid-keystroke would reset the input to the stale value.
  useEffect(() => {
    if (pendingTextRef.current !== null) {
      return;
    }
    if (value === internalValue) {
      return;
    }
    setInternalValue(value);
    setCurrentLength(value.length);
  }, [value, internalValue]);

  const handleChangeText = useCallback(
    (text: string) => {
      setInternalValue(text);
      setCurrentLength(text.length);

      if (debounceTime <= 0) {
        debounceTimer.cancel();
        pendingTextRef.current = null;
        onChangeText?.(text);
        return;
      }

      pendingTextRef.current = text;
      debounceTimer.schedule(() => {
        pendingTextRef.current = null;
        onChangeText?.(text);
      }, debounceTime);
    },
    [debounceTime, onChangeText, debounceTimer],
  );

  // A field unmounted mid-debounce still hands its last keystrokes to the parent.
  useEffect(
    () => () => {
      if (pendingTextRef.current !== null) {
        onChangeTextRef.current?.(pendingTextRef.current);
      }
    },
    [onChangeTextRef],
  );

  const handleClear = () => {
    // Cancel any pending debounce before clearing — otherwise the timer fires after the clear,
    // calls onChangeText with the old text, and the parent restores the value we just erased.
    debounceTimer.cancel();
    pendingTextRef.current = null;
    setInternalValue('');
    setCurrentLength(0);
    setContentHeight(0);
    setSuffixOverlayReady(false);
    onChangeText?.('');
  };

  const labelTop = labelAnimation.interpolate({
    inputRange: [0, 1],
    outputRange: [LABEL_TOP_POSITION_INACTIVE, LABEL_TOP_POSITION_ACTIVE],
  });

  const labelFontSize = labelAnimation.interpolate({
    inputRange: [0, 1],
    outputRange: [16, 10],
  });

  const labelOffset = label ? LABEL_OFFSET_ACTIVE : 0;
  const minHeight =
    isMultiline && minLines === 1
      ? Math.max(TEXT_FIELD_HEIGHT, minLines * LINE_HEIGHT + PADDING + labelOffset)
      : minLines * LINE_HEIGHT + PADDING + labelOffset;

  const textAreaTopPadding = label
    ? isActive
      ? LABEL_OFFSET_ACTIVE + 12
      : (TEXT_FIELD_HEIGHT - LINE_HEIGHT) / 2
    : 8;
  const textAreaBottomPadding = 8;

  const containerHeight = isMultiline
    ? Math.max(
        minHeight,
        contentHeight > 0 ? textAreaTopPadding + contentHeight + textAreaBottomPadding : minHeight,
        TEXT_FIELD_HEIGHT,
      )
    : TEXT_FIELD_HEIGHT;

  const borderColor = error
    ? theme.colors.accentDanger
    : isFocused
    ? transparentBorder
      ? 'transparent'
      : theme.colors.accentBrand
    : 'transparent';

  const containerStyle: ViewStyle = {
    ...(growToContent ? { minHeight } : { height: containerHeight }),
    backgroundColor: theme.colors.surfacePrimary,
    borderRadius: BORDER_RADIUS,
    borderWidth: 1,
    borderColor,
    ...theme.boxShadow,
    shadowOpacity: 0.04,
    opacity: enabled ? 1 : 0.5,
    ...style,
  };

  const sharedPadding = useMemo(
    () => ({
      paddingHorizontal: 16,
      paddingVertical: 8,
      ...(label
        ? { paddingTop: isActive ? LABEL_OFFSET_ACTIVE + 12 : (TEXT_FIELD_HEIGHT - 24) / 2 }
        : {}),
      paddingRight:
        trailingIcon && showClearInputButton ? 92 : trailingIcon || showClearInputButton ? 40 : 16,
    }),
    [label, isActive, trailingIcon, showClearInputButton],
  );

  const suffixInputTextStyle: TextStyle = useMemo(
    () => ({
      ...AquaTypography.body1,
      lineHeight: undefined,
      includeFontPadding: false,
      ...inputStyle,
    }),
    [inputStyle],
  );

  // On Android, `color: 'transparent'` doesn't fully hide text — the selection highlight and
  // cursor are still drawn in the wrong color. Using surfacePrimary makes text invisible instead.
  const hiddenInputTextColor =
    Platform.OS === 'android' ? theme.colors.surfacePrimary : 'transparent';

  const textInputStyle: TextStyle = useMemo(
    () => ({
      ...suffixInputTextStyle,
      color: isColoredOverlay ? hiddenInputTextColor : theme.colors.textPrimary,
      ...sharedPadding,
      ...(growToContent ? {} : { flex: 1 }),
      ...(isMultiline && { textAlignVertical: 'top' as const }),
    }),
    [
      suffixInputTextStyle,
      isColoredOverlay,
      hiddenInputTextColor,
      theme.colors.textPrimary,
      sharedPadding,
      growToContent,
      isMultiline,
    ],
  );

  const suffixTextInputStyle: TextStyle = useMemo(
    () => ({
      ...textInputStyle,
      color: hideSuffixInputText ? hiddenInputTextColor : theme.colors.textPrimary,
      // Reserve space so the cursor cannot scroll into the suffix region.
      paddingRight: sharedPadding.paddingRight + measuredSuffixWidth + SUFFIX_CURSOR_GAP,
    }),
    [
      textInputStyle,
      hideSuffixInputText,
      hiddenInputTextColor,
      theme.colors.textPrimary,
      sharedPadding.paddingRight,
      measuredSuffixWidth,
    ],
  );

  const renderTextInputProps = {
    ref: inputRef,
    value: internalValue,
    onChangeText: handleChangeText,
    autoFocus: forceFocus,
    // Compose with the caller's handlers; a spread onFocus/onBlur would otherwise clobber setIsFocused.
    onFocus: (e: Parameters<NonNullable<TextInputProps['onFocus']>>[0]) => {
      if (!forceFocus) setIsFocused(true);
      onFocusProp?.(e);
    },
    onBlur: (e: Parameters<NonNullable<TextInputProps['onBlur']>>[0]) => {
      if (!forceFocus) setIsFocused(false);
      onBlurProp?.(e);
    },
    // Unset unless obscured: on Android even `false` runs a setter that clears the input-type bits
    // keyboardType="visible-password" and "url" set, depending on the order the props land in.
    secureTextEntry: obscureText || undefined,
    editable: enabled,
    maxLength,
    placeholderTextColor: theme.colors.textSecondary,
    maxFontSizeMultiplier: MAX_FONT_SIZE_MULTIPLIER,
  };

  return (
    <View style={{ opacity: enabled ? 1 : 0.5 }}>
      <View style={containerStyle}>
        {label && (
          <Animated.View
            style={[
              styles.labelContainer,
              {
                top: labelTop,
                left: 16,
              },
            ]}
            pointerEvents="none"
          >
            <Animated.Text
              style={[
                styles.label,
                {
                  fontSize: labelFontSize,
                  // Label only red on error for non-multiline fields
                  color:
                    error && !isMultiline
                      ? theme.colors.accentDanger
                      : labelTextColor || theme.colors.textSecondary,
                  fontWeight: isActive ? '600' : '400',
                },
              ]}
              maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
            >
              {label}
            </Animated.Text>
          </Animated.View>
        )}

        {trailingSuffix ? (
          <TextInput
            {...renderTextInputProps}
            style={suffixTextInputStyle}
            selectionColor={usesSuffixOverlay ? theme.colors.accentBrand : undefined}
            cursorColor={usesSuffixOverlay ? theme.colors.accentBrand : undefined}
            {...textInputProps}
          />
        ) : (
          <TextInput
            {...renderTextInputProps}
            style={textInputStyle}
            selectionColor={isColoredOverlay ? theme.colors.accentBrand : undefined}
            cursorColor={isColoredOverlay ? theme.colors.accentBrand : undefined}
            {...textInputProps}
            onContentSizeChange={e => {
              if (isMultiline && !growToContent) {
                const maxHeight = maxLines * LINE_HEIGHT + PADDING;
                setContentHeight(Math.min(e.nativeEvent.contentSize.height, maxHeight));
              }
            }}
            multiline={isMultiline}
          />
        )}

        {/* Suffix overlay: the TextInput is transparent when text is present; this overlay renders
            the value + suffix as a horizontal Text row. A ScrollView auto-scrolls to keep the
            end of the user's text (just before the suffix) in view as they type. */}
        {usesSuffixOverlay && (
          <View
            // opacity:0 (not unmount) keeps layout stable; also hidden until the first scroll
            // position is confirmed to avoid a visible snap on the first keystroke.
            style={[
              styles.coloredOverlay,
              sharedPadding,
              (!hasText || !suffixOverlayReady) && styles.suffixOverlayHidden,
            ]}
            pointerEvents="none"
          >
            {hasText ? (
              <ScrollView
                ref={suffixScrollRef}
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.suffixOverlayScroll}
                contentContainerStyle={styles.suffixOverlayScrollContent}
                onContentSizeChange={() => {
                  // Scroll to the very end so both the typed text and the suffix remain visible.
                  // SUFFIX_CURSOR_GAP is handled by marginLeft on the suffix Text node, not here.
                  suffixScrollRef.current?.scrollToEnd({ animated: false });
                  if (!suffixOverlayReady) setSuffixOverlayReady(true);
                }}
              >
                <Text
                  style={[suffixInputTextStyle, { color: theme.colors.textPrimary }]}
                  maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
                >
                  {internalValue}
                </Text>
                <Text
                  style={[
                    suffixInputTextStyle,
                    { color: theme.colors.textSecondary, marginLeft: SUFFIX_CURSOR_GAP },
                  ]}
                  onLayout={e => setMeasuredSuffixWidth(e.nativeEvent.layout.width)}
                  maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
                >
                  {trailingSuffix}
                </Text>
              </ScrollView>
            ) : null}
          </View>
        )}

        {isColoredOverlay && (
          <View style={[styles.coloredOverlay, sharedPadding]} pointerEvents="none">
            <AquaColoredText
              text={internalValue}
              colorType={coloredTextType}
              style={{
                ...AquaTypography.body1,
                color: theme.colors.textPrimary,
                ...inputStyle,
              }}
            />
          </View>
        )}

        {(showClearInputButton || trailingIcon) && (
          <View style={styles.trailingContainer}>
            {showClearInputButton && hasText && (
              <TouchableOpacity
                onPress={handleClear}
                style={styles.clearButton}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <View
                  style={[styles.clearIcon, { backgroundColor: theme.colors.surfaceBorderPrimary }]}
                >
                  <CloseIcon size={14} color={theme.colors.textTertiary} />
                </View>
              </TouchableOpacity>
            )}
            {showClearInputButton && hasText && trailingIcon && (
              <View
                style={{
                  width: 1,
                  alignSelf: 'stretch',
                  backgroundColor: theme.colors.surfaceBorderSecondary,
                  marginVertical: 8,
                  marginLeft: 12,
                  marginRight: 16,
                }}
              />
            )}
            {trailingIcon && (
              <TouchableOpacity
                onPress={enabled ? onTrailingTap : undefined}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              >
                {trailingIcon}
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>

      {(assistiveText || showCounter) && (
        <View style={[styles.assistiveContainer, { marginTop: ASSISTIVE_TEXT_GAP }]}>
          {assistiveText && (
            <AquaText.caption1Medium
              text={assistiveText}
              color={
                error ? theme.colors.accentDanger : assistiveTextColor || theme.colors.textSecondary
              }
              style={styles.assistiveText}
            />
          )}
          {showCounter && maxLength && <View style={styles.assistiveSpacer} />}
          {showCounter && maxLength && (
            <AquaText.caption1Medium
              text={`${currentLength}/${maxLength}`}
              color={counterTextColor || theme.colors.textSecondary}
            />
          )}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  labelContainer: {
    position: 'absolute',
    zIndex: 1,
  },
  label: {
    fontFamily: 'Inter',
  },
  coloredOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  suffixOverlayHidden: {
    opacity: 0,
  },
  suffixOverlayScroll: {
    flex: 1,
  },
  suffixOverlayScrollContent: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  trailingContainer: {
    position: 'absolute',
    right: 16,
    top: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
  },
  clearButton: {
    padding: 4,
  },
  clearIcon: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  assistiveContainer: {
    flexDirection: 'row',
  },
  // Only present when a counter needs pushing to the right edge — rendered unconditionally it
  // took an equal share of the row and halved the width available to the message.
  assistiveSpacer: {
    flex: 1,
  },
  assistiveText: {
    flex: 1,
  },
});
