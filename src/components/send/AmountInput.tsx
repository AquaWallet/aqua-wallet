import React, { useMemo, useRef } from 'react';
import {
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
  type TextInputInstance,
} from 'react-native';
import type { ViewStyle } from 'react-native';
import type { CurrencyCode, DisplayUnit } from '../../services';
import { Asset, getCurrencyInfo, InputMode, useUtils, useTranslation } from '../../services';
import { useDismissKeyboardOnAppActive } from '../../hooks';
import { useAquaTheme } from '../../theme/theme';
import { FORCE_LTR_TEXT_STYLE, FORCE_LTR_VIEW_STYLE, forceLTRText } from '../../theme/rtl';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../utils/fontScale';
import { AssetDropdown } from '../AssetDropdown';
import { AquaAssetIcon, CloseIcon } from '../Icon';
import { AquaIcon } from '../Icon/AquaIcon';
import { AquaSkeleton } from '../AquaSkeleton';
import { AquaText } from '../Text/AquaText';
import type { AmountInputSelection } from '../../types/numpad';

export interface AmountInputDropdown {
  assets: Asset[];
  isExpanded: boolean;
  onToggle: () => void;
  onAssetSelect: (asset: Asset) => void;
  displayUnit?: DisplayUnit;
  currencyCode?: CurrencyCode;
}

export interface AmountInputProps {
  value: string;
  asset: Asset;
  ticker: string;
  balance?: string;
  /**
   * Fiat ↔ crypto conversion line, as produced by `useAmountInput().conversionAmount`.
   * - `string`  → render as text.
   * - `null`    → **loading**: the per-currency rate is still fetching; render a skeleton.
   * - `undefined` / empty string → hide the row (no exchange rate, or the asset has no fiat rate).
   */
  conversionAmount?: string | null;
  error?: string;
  /** Override the balance label entirely (e.g., "Min: 24.00" for limit violations) */
  balanceOverride?: string;
  showBalance?: boolean;
  isSwapable?: boolean;
  inputMode?: InputMode;
  currencyCode?: CurrencyCode;
  selection?: AmountInputSelection;
  onClear?: () => void;
  onInputTypeSwap?: () => void;
  onSelectionChange?: (selection: AmountInputSelection) => void;
  displayOnly?: boolean;
  dropdown?: AmountInputDropdown;
  style?: ViewStyle;
}

const AssetChip: React.FC<{
  asset: Asset;
  ticker: string;
  dropdown?: AmountInputDropdown;
}> = ({ asset, ticker, dropdown }) => {
  const { theme } = useAquaTheme();

  const content = (
    <>
      <AquaAssetIcon asset={asset} size={18} />
      <View style={styles.chipIconSpacer} />
      <AquaText.body2SemiBold text={ticker} style={{ color: theme.colors.textPrimary }} />
    </>
  );

  if (dropdown) {
    return (
      <TouchableOpacity
        style={[styles.assetChip, { backgroundColor: theme.colors.surfaceSecondary }]}
        onPress={dropdown.onToggle}
        activeOpacity={0.7}
      >
        {content}
        <View
          style={[
            styles.chipChevron,
            { transform: [{ rotate: dropdown.isExpanded ? '180deg' : '0deg' }] },
          ]}
        >
          <AquaIcon.caretDown size={16} color={theme.colors.textTertiary} />
        </View>
      </TouchableOpacity>
    );
  }

  return (
    <View style={[styles.assetChip, { backgroundColor: theme.colors.surfaceSecondary }]}>
      {content}
      <View style={styles.chipTrailingSpacer} />
    </View>
  );
};

export const AmountInput: React.FC<AmountInputProps> = ({
  value,
  asset,
  ticker,
  balance,
  conversionAmount,
  error,
  balanceOverride,
  showBalance = true,
  isSwapable = true,
  inputMode,
  currencyCode,
  selection,
  onClear,
  onInputTypeSwap,
  onSelectionChange,
  displayOnly = false,
  dropdown,
  style,
}) => {
  const { theme } = useAquaTheme();
  const { format } = useUtils();
  const { t } = useTranslation();
  const inputRef = useRef<TextInputInstance>(null);

  useDismissKeyboardOnAppActive(!displayOnly);

  const currencySymbol =
    inputMode === InputMode.Fiat && currencyCode ? getCurrencyInfo(currencyCode).format.symbol : '';

  const displayValue = useMemo(() => {
    if (!value) return '';
    if (inputMode === InputMode.Fiat) {
      return `${currencySymbol}${value}`;
    }
    return value;
  }, [value, inputMode, currencySymbol]);

  // Adjust selection for currency symbol prefix in fiat mode.
  // The hook calculates cursor positions relative to the raw amount string,
  // but TextInput displays the prefixed string (e.g., "$1,234.56").
  const adjustedSelection = useMemo(() => {
    if (!selection || !currencySymbol || !value) return selection;
    const offset = currencySymbol.length;
    return {
      start: selection.start + offset,
      end: selection.end + offset,
    };
  }, [selection, currencySymbol]);

  const hasValue = value && value !== '0' && value !== '';

  const placeholder = useMemo(() => {
    if (inputMode === InputMode.Fiat && currencyCode) {
      const symbol = getCurrencyInfo(currencyCode).format.symbol;
      const formattedZero = format.fiat(0, currencyCode, { withSymbol: false });
      return `${symbol}${formattedZero}`;
    }
    return '0';
  }, [inputMode, currencyCode, format]);

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.surfacePrimary }, style]}>
      {/* First Row: Amount Input + Clear Button + Asset Chip */}
      <View style={[styles.topRow, FORCE_LTR_VIEW_STYLE]}>
        <View style={styles.amountInputContainer}>
          {displayOnly ? (
            <AquaText.h5SemiBold
              text={forceLTRText(displayValue || placeholder)}
              style={{
                color: displayValue ? theme.colors.textPrimary : theme.colors.textTertiary,
                ...FORCE_LTR_TEXT_STYLE,
              }}
              numberOfLines={1}
            />
          ) : (
            <TextInput
              ref={inputRef}
              value={displayValue}
              placeholder={placeholder}
              placeholderTextColor={theme.colors.textTertiary}
              style={[
                styles.amountInput,
                { color: theme.colors.textPrimary },
                FORCE_LTR_TEXT_STYLE,
              ]}
              keyboardType="numeric"
              showSoftInputOnFocus={false}
              caretHidden={false}
              selectionColor={theme.colors.accentBrand}
              selectionHandleColor={theme.colors.accentBrand}
              cursorColor={theme.colors.accentBrand}
              underlineColorAndroid="transparent"
              autoCorrect={false}
              spellCheck={false}
              autoCapitalize="none"
              autoComplete="off"
              importantForAutofill="no"
              contextMenuHidden={true}
              disableFullscreenUI={true}
              textContentType="none"
              selection={adjustedSelection}
              onSelectionChange={e => {
                const sel = e.nativeEvent.selection;
                if (currencySymbol && value) {
                  const offset = currencySymbol.length;
                  onSelectionChange?.({
                    start: Math.max(0, sel.start - offset),
                    end: Math.max(0, sel.end - offset),
                  });
                } else {
                  onSelectionChange?.(sel);
                }
              }}
              editable={true}
              onChangeText={() => {}}
              maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
            />
          )}
        </View>

        {!displayOnly && hasValue && onClear && (
          <>
            <TouchableOpacity
              onPress={onClear}
              style={[styles.clearButton, { backgroundColor: theme.colors.surfaceSecondary }]}
              activeOpacity={0.7}
            >
              <CloseIcon size={14} color={theme.colors.textTertiary} />
            </TouchableOpacity>
            <View style={{ width: 16 }} />
          </>
        )}

        <AssetChip asset={asset} ticker={ticker} dropdown={dropdown} />
      </View>

      {/* Bottom Row: Conversion Amount + Balance/Error (invisible when dropdown is expanded) */}
      <View style={dropdown?.isExpanded ? { opacity: 0, pointerEvents: 'none' } : undefined}>
        <View style={{ height: 8 }} />

        <View style={styles.bottomRow}>
          {/* Conversion Amount with Swap Button.
              - string → render text
              - null   → render skeleton (per-currency rate still fetching)
              - undefined / '' → row hidden (no rate, or asset has no fiat rate) */}
          {conversionAmount !== undefined && conversionAmount !== '' && (
            <TouchableOpacity
              onPress={onInputTypeSwap}
              activeOpacity={0.7}
              // Dead-tap prevention while loading — toggle can't do anything without a rate.
              disabled={!onInputTypeSwap || conversionAmount === null}
              style={styles.conversionRow}
            >
              {conversionAmount === null ? (
                <AquaSkeleton.Text width={80} />
              ) : (
                <AquaText.body2Medium
                  text={forceLTRText(conversionAmount)}
                  style={{ color: theme.colors.textSecondary, ...FORCE_LTR_TEXT_STYLE }}
                />
              )}
              {isSwapable && onInputTypeSwap && conversionAmount !== null && (
                <>
                  <View style={{ width: 8 }} />
                  <View
                    style={[
                      styles.swapIconContainer,
                      { backgroundColor: theme.colors.surfaceSecondary },
                    ]}
                  >
                    <AquaIcon.switching size={12} color={theme.colors.textTertiary} />
                  </View>
                </>
              )}
            </TouchableOpacity>
          )}

          <View style={{ width: 16 }} />

          {/* An override alone is enough: screens with no balance to show still use this row
              to surface the offending limit. */}
          {showBalance && (balanceOverride || balance) && (
            <View style={styles.balanceContainer}>
              <AquaText.body2Medium
                text={balanceOverride || t('amountInputBalance', { balance })}
                style={{
                  color: error ? theme.colors.accentDanger : theme.colors.textSecondary,
                }}
                numberOfLines={1}
              />
            </View>
          )}
        </View>
      </View>

      {/* Asset Dropdown Overlay */}
      {dropdown?.isExpanded && (
        <AssetDropdown
          selectedAsset={asset}
          assets={dropdown.assets}
          onAssetSelect={dropdown.onAssetSelect}
          displayUnit={dropdown.displayUnit}
          currencyCode={dropdown.currencyCode}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    padding: 16,
    overflow: 'visible',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  amountInputContainer: {
    flex: 1,
  },
  amountInput: {
    fontSize: 20,
    fontFamily: 'Inter-SemiBold',
    fontWeight: '600',
    padding: 0,
    margin: 0,
    borderWidth: 0,
    borderBottomWidth: 0,
    backgroundColor: 'transparent',
    textDecorationLine: 'none',
    includeFontPadding: false,
  },
  clearButton: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  assetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 32,
  },
  chipIconSpacer: {
    width: 8,
  },
  chipChevron: {
    marginLeft: 2,
  },
  chipTrailingSpacer: {
    width: 8,
  },
  bottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  conversionRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  swapIconContainer: {
    width: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  balanceContainer: {
    flex: 1,
    alignItems: 'flex-end',
  },
});
