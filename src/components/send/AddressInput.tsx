import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  View,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ViewStyle,
  TextStyle,
  type TextInputInstance,
} from 'react-native';
import Svg, { Path, Line } from 'react-native-svg';
import { useAquaTheme } from '../../theme/theme';
import { useTranslation } from '../../services';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../utils/fontScale';

const VISIBLE_CHARS_LENGTH = 12;
const LENGTH_OF_ELLIPSIS = 3;

const getCompressedAddress = (address: string): string => {
  const compressedAddressLength = VISIBLE_CHARS_LENGTH + LENGTH_OF_ELLIPSIS + VISIBLE_CHARS_LENGTH;

  if (address.length > compressedAddressLength) {
    const start = address.substring(0, VISIBLE_CHARS_LENGTH);
    const end = address.substring(address.length - VISIBLE_CHARS_LENGTH);
    const ellipsis = '.'.repeat(LENGTH_OF_ELLIPSIS);
    return `${start}${ellipsis}${end}`;
  }
  return address;
};

export interface AddressInputProps {
  value: string;
  onChangeText: (text: string) => void;
  onScanPress: () => void;
  hintText?: string;
  disabled?: boolean;
  style?: ViewStyle;
}

export const AddressInput: React.FC<AddressInputProps> = ({
  value,
  onChangeText,
  onScanPress,
  hintText,
  disabled = false,
  style,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const placeholderText = hintText ?? t('addressInputHint');
  const [isFocused, setIsFocused] = useState(false);
  const [fullAddress, setFullAddress] = useState(value);
  const [displayValue, setDisplayValue] = useState(value);
  const inputRef = useRef<TextInputInstance>(null);

  useEffect(() => {
    if (isFocused) {
      setDisplayValue(fullAddress);
    } else {
      setDisplayValue(getCompressedAddress(fullAddress));
    }
  }, [isFocused, fullAddress]);

  useEffect(() => {
    setFullAddress(value);
  }, [value]);

  const handleFocus = useCallback(() => {
    setIsFocused(true);
  }, []);

  const handleBlur = useCallback(() => {
    setIsFocused(false);
  }, []);

  const handleChangeText = useCallback(
    (text: string) => {
      setFullAddress(text);
      onChangeText(text);
    },
    [onChangeText],
  );

  const handleClear = useCallback(() => {
    setFullAddress('');
    onChangeText('');
  }, [onChangeText]);

  const handleScanPress = useCallback(() => {
    if (!disabled) {
      onScanPress();
    }
  }, [disabled, onScanPress]);

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: theme.colors.surfaceSecondary,
          borderColor: theme.colors.surfaceTertiary,
        },
        style,
      ]}
    >
      <TextInput
        ref={inputRef}
        value={displayValue}
        onChangeText={handleChangeText}
        onFocus={handleFocus}
        onBlur={handleBlur}
        editable={!disabled}
        placeholder={placeholderText}
        placeholderTextColor={theme.colors.textTertiary}
        style={[
          styles.input,
          {
            color: theme.colors.textPrimary,
            fontFamily: 'Inter-SemiBold',
          } as TextStyle,
        ]}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        multiline={false}
        maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
      />

      <View style={styles.buttonContainer}>
        {fullAddress.length > 0 && !disabled && (
          <TouchableOpacity
            onPress={handleClear}
            style={styles.iconButton}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Svg width={20} height={20} viewBox="0 0 20 20">
              <Path
                d="M10 0C4.48 0 0 4.48 0 10s4.48 10 10 10 10-4.48 10-10S15.52 0 10 0z"
                fill={theme.colors.textTertiary}
              />
              <Line
                x1="6"
                y1="6"
                x2="14"
                y2="14"
                stroke={theme.colors.surfaceSecondary}
                strokeWidth="2"
                strokeLinecap="round"
              />
              <Line
                x1="14"
                y1="6"
                x2="6"
                y2="14"
                stroke={theme.colors.surfaceSecondary}
                strokeWidth="2"
                strokeLinecap="round"
              />
            </Svg>
          </TouchableOpacity>
        )}

        {/* Scan Button - QR code icon */}
        <TouchableOpacity
          onPress={handleScanPress}
          style={styles.iconButton}
          disabled={disabled}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Svg width={18} height={18} viewBox="0 0 19 19" fill="none">
            <Path
              d="M1 6.4V3.4C1 2.07452 2.07452 1 3.4 1H6.4M12.4 1H15.4C16.7255 1 17.8 2.07452 17.8 3.4V6.4M1 12.4V15.4C1 16.7255 2.07452 17.8 3.4 17.8H6.4M17.8 12.4V15.4C17.8 16.7255 16.7255 17.8 15.4 17.8H12.4M1 9.4H14.2"
              stroke={theme.colors.textPrimary}
              strokeWidth="2"
              strokeLinecap="round"
            />
          </Svg>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
    minHeight: 56,
  },
  input: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    paddingRight: 8,
    paddingVertical: 0,
    includeFontPadding: false,
  },
  buttonContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconButton: {
    padding: 4,
  },
});
