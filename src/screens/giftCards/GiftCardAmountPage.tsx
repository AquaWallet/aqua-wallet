import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import {
  AquaButton,
  AquaCard,
  AquaIcon,
  AquaListItem,
  AquaRadio,
  AquaText,
} from '../../components';
import { AquaNumpad } from '../../components/send/AquaNumpad';
import {
  Asset,
  AssetId,
  InputMode,
  applyFiatNumpadKey,
  formatGiftCardAmount,
  formatGiftCardSpans,
  freeAmountDecimalPlaces,
  markUnknownCurrencyDigits,
  getCurrencyFormat,
  isValidCurrencyCode,
  useGiftCardAmountValidation,
  useTranslation,
  useUtils,
  type FormatRules,
  type GiftCardAmountRange,
  type GiftCardProduct,
} from '../../services';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme';
import type { NumpadKey } from '../../types/numpad';

/**
 * format.input's fiat branch never reads its `asset` argument (it only uses
 * inputMode/currency) — this is a required-but-inert placeholder, not a real
 * funding asset. See formatFiatInput in services/utils/format/formatInput.ts.
 */
const FORMAT_PLACEHOLDER_ASSET = Asset.fromId(AssetId.BTC);

export interface GiftCardAmountPageProps {
  product: GiftCardProduct | null;
  amount: number | null;
  onAmountChange: (amount: number | null) => void;
  isEnteringOtherAmount: boolean;
  onEnteringOtherAmountChange: (entering: boolean) => void;
  onContinue: () => void;
}

function applyCurrencySymbol(amount: string, rules: FormatRules): string {
  return rules.isSymbolLeading ? `${rules.symbol}${amount}` : `${amount} ${rules.symbol}`;
}

const FixedAmountPicker: React.FC<{
  product: GiftCardProduct;
  amount: number | null;
  onAmountChange: (amount: number | null) => void;
  onOtherAmount?: () => void;
}> = ({ product, amount, onAmountChange, onOtherAmount }) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const { fixed } = product.amounts;
  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.fixedList}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <AquaCard.surface borderRadius={8}>
        {fixed.map((value, index) => (
          <AquaListItem
            key={value}
            title={formatGiftCardAmount(value, product)}
            iconTrailing={<AquaRadio isSelected={amount === value} size="small" />}
            onTap={() => onAmountChange(value)}
            showSeparator={index < fixed.length - 1 || onOtherAmount !== undefined}
          />
        ))}
        {onOtherAmount ? (
          <AquaListItem
            title={t('giftCardOtherAmount')}
            iconTrailing={<AquaIcon.chevronForward size={18} color={theme.colors.textTertiary} />}
            onTap={onOtherAmount}
          />
        ) : null}
      </AquaCard.surface>
    </ScrollView>
  );
};

// Not useAmountInput: that hook needs an Asset and yields sats, while this is a fiat face value.
const VariableAmountEntry: React.FC<{
  product: GiftCardProduct;
  ranges: GiftCardAmountRange[];
  amount: number | null;
  onAmountChange: (amount: number | null) => void;
  hint: string;
  hintIsError: boolean;
  onChooseFromList?: () => void;
}> = ({ product, ranges, amount, onAmountChange, hint, hintIsError, onChooseFromList }) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const { format, parse } = useUtils();
  const maxDecimalPlaces = freeAmountDecimalPlaces(ranges);
  const allowDecimal = maxDecimalPlaces > 0;
  const currencyCode = isValidCurrencyCode(product.currency) ? product.currency : null;
  const [raw, setRaw] = useState(() => (amount != null ? String(amount) : ''));

  useEffect(() => {
    if (amount == null && raw !== '') {
      setRaw('');
    }
  }, [amount, raw]);

  const handleKeyPress = useCallback(
    (key: NumpadKey) => {
      const nextRaw = applyFiatNumpadKey(raw, key, maxDecimalPlaces);
      setRaw(nextRaw);
      onAmountChange(nextRaw ? parse.rawFiat(nextRaw) : null);
    },
    [raw, maxDecimalPlaces, parse, onAmountChange],
  );

  const display = currencyCode
    ? applyCurrencySymbol(
        format.input(
          raw,
          raw.length,
          InputMode.Fiat,
          FORMAT_PLACEHOLDER_ASSET,
          undefined,
          currencyCode,
        ).formatted,
        getCurrencyFormat(currencyCode),
      )
    : markUnknownCurrencyDigits(raw || '0', product);

  return (
    <View style={styles.variableBody}>
      <View style={styles.variableAmountZone}>
        <AquaText.h3SemiBold text={display} style={{ color: theme.colors.textPrimary }} />
        <AquaText.body2
          text={hint}
          style={{
            color: hintIsError ? theme.colors.accentDanger : theme.colors.textSecondary,
          }}
        />
        {onChooseFromList ? (
          <AquaButton.tertiary text={t('giftCardChooseAmount')} onPress={onChooseFromList} />
        ) : null}
      </View>
      <AquaNumpad onKeyPress={handleKeyPress} decimalAllowed={allowDecimal} />
    </View>
  );
};

export const GiftCardAmountPage: React.FC<GiftCardAmountPageProps> = ({
  product,
  amount,
  onAmountChange,
  isEnteringOtherAmount,
  onEnteringOtherAmountChange,
  onContinue,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const { isValid, error } = useGiftCardAmountValidation(product, amount);

  if (!product) {
    return <View style={styles.container} />;
  }

  const { fixed, ranges } = product.amounts;
  const hasRanges = ranges.length > 0;

  return (
    <View style={styles.container}>
      {hasRanges && (fixed.length === 0 || isEnteringOtherAmount) ? (
        <VariableAmountEntry
          product={product}
          ranges={ranges}
          amount={amount}
          onAmountChange={onAmountChange}
          hint={error ?? formatGiftCardSpans(ranges, product)}
          hintIsError={error !== null}
          onChooseFromList={fixed.length > 0 ? () => onEnteringOtherAmountChange(false) : undefined}
        />
      ) : (
        <FixedAmountPicker
          product={product}
          amount={amount}
          onAmountChange={onAmountChange}
          onOtherAmount={hasRanges ? () => onEnteringOtherAmountChange(true) : undefined}
        />
      )}
      <View
        style={[
          styles.footer,
          {
            backgroundColor: theme.colors.surfaceBackground,
            borderTopColor: theme.colors.surfaceBorderPrimary,
            borderTopWidth: 1,
          },
        ]}
      >
        <AquaButton.primary text={error ?? t('next')} onPress={onContinue} disabled={!isValid} />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  fixedList: {
    padding: spacing.m1,
  },
  variableBody: {
    flex: 1,
    paddingHorizontal: spacing.m1,
    paddingBottom: spacing.m1,
  },
  variableAmountZone: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: spacing.s,
  },
  footer: {
    paddingHorizontal: spacing.m1,
    paddingTop: 12,
    paddingBottom: 12,
  },
});
