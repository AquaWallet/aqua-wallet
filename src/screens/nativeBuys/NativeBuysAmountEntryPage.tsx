import React, { useCallback } from 'react';
import { View, StyleSheet } from 'react-native';
import { AquaButton, AquaSkeleton, AquaText, AquaCountryFlag } from '../../components';
import { AquaNumpad } from '../../components/send/AquaNumpad';
import type { NumpadKey } from '../../types/numpad';
import { useAquaTheme } from '../../theme/theme';
import {
  applyFiatNumpadKey,
  useUtils,
  getCurrencyFormat,
  getCurrencyInfo,
  useTranslation,
  useNativeBuysFiatAmountValidation,
} from '../../services';
import { Asset, AssetId } from '../../services/wallet/types';
import { CurrencyCode } from '../../services/utils/types';
import type { NativeBuysQuote } from '../../services/nativeBuys/types';

const btcAsset = Asset.fromId(AssetId.BTC);

export interface NativeBuysAmountEntryPageProps {
  rawAmount: string;
  onRawAmountChange: (raw: string) => void;
  fiatCurrency: CurrencyCode | null;
  activeQuote: NativeBuysQuote | null;
  isLoadingQuote: boolean;
  quoteError: boolean;
  payoutAmount: number | null;
  btcAddress: string | null;
  onContinue: () => void;
}

export const NativeBuysAmountEntryPage: React.FC<NativeBuysAmountEntryPageProps> = ({
  rawAmount,
  onRawAmountChange,
  fiatCurrency,
  activeQuote,
  isLoadingQuote,
  quoteError,
  payoutAmount,
  btcAddress,
  onContinue,
}) => {
  const { theme } = useAquaTheme();
  const { format, parse } = useUtils();
  const { t } = useTranslation();

  const inputFloat = parse.rawFiat(rawAmount);
  const maxDecimalPlaces = fiatCurrency ? getCurrencyFormat(fiatCurrency).decimalPlaces : 2;

  // Amount step hasn't picked a method yet — validate against the best quote's default.
  const { isValid: amountIsValid, amountBoundMessage } = useNativeBuysFiatAmountValidation({
    amount: inputFloat,
    fiatCurrency,
    quote: activeQuote,
  });

  const primaryLine =
    fiatCurrency === null
      ? ''
      : rawAmount
      ? format.fiat(inputFloat, fiatCurrency)
      : format.fiat(0, fiatCurrency);

  // payoutAmount already falls back to the reference-rate estimate when the ramp quote
  // errors out — prefer showing that over the error message whenever it's available.
  const showRateError = quoteError && payoutAmount === null;

  const conversionLine: string | null = !rawAmount
    ? null
    : payoutAmount !== null
    ? format.crypto(payoutAmount, btcAsset, undefined, { withTicker: true, approx: true })
    : showRateError
    ? t('nativeBuysRateError')
    : null;

  // activeQuote may be a real quote (has payoutAmount) or a no-quote provider's
  // placeholder (no payoutAmount) — either way there's an offer to proceed with.
  const canContinue =
    !isLoadingQuote &&
    fiatCurrency !== null &&
    inputFloat > 0 &&
    btcAddress !== null &&
    activeQuote !== null &&
    amountIsValid;

  const handleNumpadKey = useCallback(
    (key: NumpadKey) => onRawAmountChange(applyFiatNumpadKey(rawAmount, key, maxDecimalPlaces)),
    [rawAmount, onRawAmountChange, maxDecimalPlaces],
  );

  return (
    <View style={styles.container}>
      <View style={styles.amountContainer}>
        {fiatCurrency !== null && (
          <View style={[styles.currencyChip, { backgroundColor: theme.colors.surfaceSecondary }]}>
            <AquaCountryFlag iso={getCurrencyInfo(fiatCurrency).meta.countryCode} size={16} />
            <AquaText.caption1SemiBold
              text={fiatCurrency}
              style={{ color: theme.colors.textPrimary, marginLeft: 6 }}
            />
          </View>
        )}

        <View style={styles.amountLines}>
          <AquaText.h3SemiBold
            text={primaryLine}
            style={{
              color: rawAmount ? theme.colors.textPrimary : theme.colors.textTertiary,
              textAlign: 'center',
            }}
          />
          <View style={styles.conversionRow}>
            {rawAmount && conversionLine === null && !showRateError ? (
              <AquaSkeleton.Text width={140} />
            ) : conversionLine !== null ? (
              <AquaText.body1Medium
                text={conversionLine}
                style={{
                  color: showRateError ? theme.colors.accentDanger : theme.colors.textSecondary,
                  textAlign: 'center',
                }}
              />
            ) : null}
            {rawAmount !== '' && amountBoundMessage !== null && (
              <AquaText.caption1
                text={amountBoundMessage}
                style={{ color: theme.colors.accentDanger, textAlign: 'center', marginTop: 4 }}
              />
            )}
          </View>
        </View>
      </View>

      <View style={styles.numpadContainer}>
        <AquaNumpad
          onKeyPress={handleNumpadKey}
          decimalAllowed={!rawAmount.includes('.')}
          decimalSeparator={fiatCurrency ? getCurrencyFormat(fiatCurrency).decimalSeparator : '.'}
        />
      </View>

      <View style={styles.buttonContainer}>
        <AquaButton.primary
          text={t('continueLabel')}
          onPress={onContinue}
          disabled={!canContinue}
        />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  currencyChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 32,
  },
  amountContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 24,
  },
  amountLines: {
    alignItems: 'center',
    gap: 8,
  },
  conversionRow: {
    minHeight: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  numpadContainer: {
    paddingBottom: 8,
  },
  buttonContainer: {
    paddingBottom: 16,
    paddingTop: 8,
  },
});
