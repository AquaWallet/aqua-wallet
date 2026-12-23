import React, { useRef, useEffect, useState } from 'react';
import { View, TextInput, StyleSheet, TextInputProps, type TextInputInstance } from 'react-native';
import { AquaText } from '../Text/AquaText';
import { AquaIcon } from '../Icon';
import { useAquaTheme } from '../../theme/theme';
import { AquaTypography } from '../../theme/typography';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../utils/fontScale';
import type { ValidationState } from '../../services';

export interface SeedInputFieldProps extends Omit<TextInputProps, 'style'> {
  index: number;
  value: string;
  validationState: ValidationState;
  onChangeText: (text: string) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  autoFocus?: boolean;
  editable?: boolean;
}

export const SeedInputField: React.FC<SeedInputFieldProps> = ({
  index,
  value,
  validationState,
  onChangeText,
  onFocus,
  onBlur,
  autoFocus = false,
  editable = true,
  ...textInputProps
}) => {
  const { theme } = useAquaTheme();
  const inputRef = useRef<TextInputInstance>(null);
  const [isFocused, setIsFocused] = useState(false);

  useEffect(() => {
    if (!autoFocus) return;
    // A pending focus left behind by another field would steal focus back, endlessly.
    const timer = setTimeout(() => inputRef.current?.focus(), 100);
    return () => clearTimeout(timer);
  }, [autoFocus]);

  const handleFocus = () => {
    setIsFocused(true);
    onFocus?.();
  };

  const handleBlur = () => {
    setIsFocused(false);
    onBlur?.();
  };

  return (
    <View style={{ backgroundColor: theme.colors.surfacePrimary }}>
      <View style={styles.innerContainer}>
        <View
          style={[
            styles.fieldContainer,
            {
              backgroundColor: isFocused ? theme.colors.surfaceSelected : 'transparent',
              borderColor: isFocused ? theme.colors.surfaceBorderSelected : 'transparent',
            },
          ]}
        >
          <View style={styles.contentRow}>
            <View style={styles.indexContainer}>
              <AquaText.body2Medium
                text={String(index)}
                style={styles.indexText}
                color={theme.colors.textTertiary}
                maxLines={1}
              />
            </View>

            <TextInput
              ref={inputRef}
              value={value}
              onChangeText={onChangeText}
              onFocus={handleFocus}
              onBlur={handleBlur}
              style={[
                styles.input,
                AquaTypography.body1Medium,
                { color: theme.colors.textPrimary },
              ]}
              placeholder={editable ? '...' : undefined}
              placeholderTextColor={theme.colors.textSecondary}
              editable={editable}
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              showSoftInputOnFocus={false}
              cursorColor={theme.colors.accentBrand}
              maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
              {...textInputProps}
            />

            <View style={styles.iconContainer}>
              {validationState === 'valid' && (
                <AquaIcon.check size={18} color={theme.colors.accentBrand} />
              )}
              {validationState === 'invalid' && (
                <AquaIcon.close size={18} color={theme.colors.accentDanger} />
              )}
            </View>
          </View>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  innerContainer: {
    padding: 4,
  },
  fieldContainer: {
    padding: 8,
    borderRadius: 4,
    borderWidth: 1,
  },
  contentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  indexContainer: {
    minWidth: 24,
    marginRight: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  indexText: {
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  input: {
    flex: 1,
    padding: 0,
    minHeight: 20,
    includeFontPadding: false,
  },
  iconContainer: {
    width: 18,
    height: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
