import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  TextInput,
  StyleSheet,
  ViewStyle,
  Platform,
  type TextInputInstance,
} from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { AquaIcon } from '../Icon';
import { useTranslation } from '../../services';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../utils/fontScale';

const BORDER_RADIUS = 8;
const FOCUS_RING_OFFSET = 2;
const FOCUS_RING_RADIUS = 10;
const FIELD_HEIGHT = 48;
const DEFAULT_DEBOUNCE_MS = 500;

export interface AquaSearchFieldProps {
  hint?: string;
  /**
   * Seeds the field on mount. The query stays owned by the caller, so a field
   * that gets remounted (moving between lists, say) comes back showing it.
   */
  initialValue?: string;
  hintTextColor?: string;
  forceFocus?: boolean;
  onChanged?: (value: string) => void;
  onSubmitted?: (value: string) => void;
  debounceTime?: number;
  style?: ViewStyle;
}

export const AquaSearchField: React.FC<AquaSearchFieldProps> = ({
  hint,
  initialValue = '',
  hintTextColor,
  forceFocus = false,
  onChanged,
  onSubmitted,
  debounceTime = DEFAULT_DEBOUNCE_MS,
  style,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const [value, setValue] = useState(initialValue);
  const [isFocused, setIsFocused] = useState(false);
  const inputRef = useRef<TextInputInstance>(null);
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (forceFocus && inputRef.current) {
      inputRef.current.focus();
    }
  }, [forceFocus]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  const handleChangeText = (text: string) => {
    setValue(text);

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = setTimeout(() => {
      onChanged?.(text);
    }, debounceTime);
  };

  const handleSubmit = () => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    onSubmitted?.(value);
  };

  return (
    <View style={[styles.container, style]}>
      {isFocused && (
        <View
          pointerEvents="none"
          style={[styles.focusRing, { borderColor: theme.colors.accentBrand }]}
        />
      )}
      <View
        style={[
          styles.inputContainer,
          {
            backgroundColor: theme.colors.surfacePrimary,
            ...theme.boxShadow,
          },
        ]}
      >
        <View style={styles.iconContainer}>
          <AquaIcon.search size={24} color={hintTextColor || theme.colors.textSecondary} />
        </View>

        <TextInput
          ref={inputRef}
          style={[
            styles.input,
            {
              color: theme.colors.textPrimary,
              fontFamily: 'Inter-Regular',
            },
          ]}
          placeholder={hint ?? t('searchTitle')}
          placeholderTextColor={hintTextColor || theme.colors.textSecondary}
          value={value}
          onChangeText={handleChangeText}
          onSubmitEditing={handleSubmit}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          returnKeyType="search"
          autoCapitalize="none"
          autoCorrect={false}
          maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
        />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
  },
  focusRing: {
    position: 'absolute',
    top: -FOCUS_RING_OFFSET,
    left: -FOCUS_RING_OFFSET,
    right: -FOCUS_RING_OFFSET,
    bottom: -FOCUS_RING_OFFSET,
    borderWidth: 1,
    borderRadius: FOCUS_RING_RADIUS,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    height: FIELD_HEIGHT,
    borderRadius: BORDER_RADIUS,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  iconContainer: {
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  input: {
    flex: 1,
    fontSize: 16,
    lineHeight: 20,
    padding: 0,
    margin: 0,
    includeFontPadding: false,
    ...Platform.select({
      web: {
        outline: 'none',
      },
    }),
  },
});
