/**
 * Fiat-primary (BRL) amount entry for the DePix on-ramp.
 *
 * - `rawAmount` is either the BRL paid (gross) or DePix received (net) depending on
 *   `isReversed`, with debounced `calculateFee` resolving the other side.
 * - Skips `useAmountInput`, built for single-asset/exchange-rate flows only.
 */

import React, { useState, useCallback, useEffect, useRef } from 'react';
import { View, StyleSheet, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AquaTopAppBar,
  AquaButton,
  AquaSkeleton,
  AquaText,
  AquaCountryFlag,
} from '../../components';
import { AquaNumpad } from '../../components/send/AquaNumpad';
import type { NumpadKey } from '../../types/numpad';
import { AquaIcon } from '../../components/Icon/AquaIcon';
import { useAquaTheme } from '../../theme/theme';
import { useAppNavigation, Routes } from '../../navigation';
import { useWallet } from '../../services';
import { AssetId } from '../../services/wallet/types';
import { useDepix } from '../../services/depix';
import { applyFiatNumpadKey, useUtils, getCurrencyFormat, useTranslation } from '../../services';
import { CurrencyCode } from '../../services/utils/types';
import type { EulenFeeCalculation } from '../../services/depix/types';
import { logger } from '../../utils/logger';
import { perfTracker } from '../../utils/perfTracker';

const LOG_TAG = 'DepixAmountEntryScreen';
const MAX_DECIMAL_PLACES = 2;
const FEE_DEBOUNCE_MS = 300;

function floatToRaw(value: number): string {
  if (value <= 0) return '';
  const fixed = value.toFixed(MAX_DECIMAL_PLACES);
  return fixed.replace(/\.?0+$/, '');
}

export const DepixAmountEntryScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { getReceiveAddress } = useWallet();
  const { submitDeposit, calculateFee } = useDepix();
  const { parse, format } = useUtils();
  const { t } = useTranslation();

  const [rawAmount, setRawAmount] = useState('');
  const [isReversed, setIsReversed] = useState(false);
  const [feeCalc, setFeeCalc] = useState<EulenFeeCalculation | null>(null);
  const [feeCalcError, setFeeCalcError] = useState(false);
  const [liquidAddress, setLiquidAddress] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getReceiveAddress(AssetId.DEPIX)
      .then(result => {
        if (!cancelled) setLiquidAddress(result?.address ?? null);
      })
      .catch(err => logger.error(LOG_TAG, 'Failed to get DePix address', err));
    return () => {
      cancelled = true;
    };
  }, [getReceiveAddress]);

  const inputFloat = parse.rawFiat(rawAmount);
  const inputCents = Math.round(inputFloat * 100);

  // Reset feeCalc immediately on each change so the skeleton shows while loading.
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    setFeeCalc(null);
    setFeeCalcError(false);

    if (inputCents <= 0) return;

    debounceRef.current = setTimeout(() => {
      const params = isReversed
        ? { netAmountBrlCents: inputCents }
        : { grossAmountBrlCents: inputCents };

      calculateFee(params)
        .then(result => {
          setFeeCalc(result);
          setFeeCalcError(false);
        })
        .catch(err => {
          logger.error(LOG_TAG, 'Failed to calculate fee', err);
          setFeeCalcError(true);
        });
    }, FEE_DEBOUNCE_MS);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [inputCents, isReversed, calculateFee]);

  const primaryLine = !isReversed
    ? format.fiat(inputCents / 100, CurrencyCode.BRL)
    : rawAmount
    ? `${rawAmount.replace('.', ',')} DePix`
    : '0 DePix';

  const conversionLine: string | null = !rawAmount
    ? null
    : feeCalcError
    ? t('depixUnableToCalculateFee')
    : feeCalc === null
    ? null
    : !isReversed
    ? `${format.fiat(feeCalc.netAmountBrlCents / 100, CurrencyCode.BRL, {
        withSymbol: false,
        approx: true,
      })} DePix`
    : format.fiat(feeCalc.grossAmountBrlCents / 100, CurrencyCode.BRL, { approx: true });

  const canContinue =
    !isSubmitting && liquidAddress !== null && feeCalc !== null && feeCalc.netAmountBrlCents > 0;

  const handleNumpadKey = useCallback((key: NumpadKey) => {
    setRawAmount(prev => applyFiatNumpadKey(prev, key, MAX_DECIMAL_PLACES));
  }, []);

  const handleToggleDirection = useCallback(() => {
    const converted = !isReversed
      ? feeCalc?.netAmountBrlCents // BRL gross → DePix net
      : feeCalc?.grossAmountBrlCents; // DePix net → BRL gross
    setRawAmount(converted ? floatToRaw(converted / 100) : '');
    setIsReversed(r => !r);
  }, [isReversed, feeCalc]);

  const handleContinue = useCallback(async () => {
    if (!canContinue || !liquidAddress || feeCalc === null) return;

    perfTracker.mark('depix-submit');
    setIsSubmitting(true);
    setSubmitError(null);

    const amountBrlCents = feeCalc.grossAmountBrlCents;

    try {
      const response = await submitDeposit(amountBrlCents, liquidAddress);
      perfTracker.measure('depix-submit', 'api-response');
      logger.log(LOG_TAG, 'Deposit created', { depositId: response.depositId });
      navigation.replace(Routes.DEPIX_QR, {
        qrCopyPaste: response.qrCopyPaste,
        depositId: response.depositId,
        amountBrlCents,
        feeBrlCents: feeCalc.extraChargesBrlCents,
      });
    } catch (error) {
      logger.error(LOG_TAG, 'Deposit submission failed', error);
      setSubmitError(t('depixCouldNotCreateDeposit'));
    } finally {
      setIsSubmitting(false);
    }
  }, [canContinue, liquidAddress, feeCalc, submitDeposit, navigation, t]);

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['bottom']}
    >
      <AquaTopAppBar
        title={t('depixGetDepixTitle')}
        showBackButton
        onBackPressed={() => navigation.goBack()}
      />

      <View style={styles.content}>
        <View style={styles.amountContainer}>
          <View style={[styles.currencyChip, { backgroundColor: theme.colors.surfaceSecondary }]}>
            <AquaCountryFlag iso="BR" size={16} />
            <AquaText.caption1SemiBold
              text="BRL"
              style={{ color: theme.colors.textPrimary, marginLeft: 6 }}
            />
          </View>

          <View style={styles.amountArea}>
            <View style={styles.amountLines}>
              <AquaText.h3SemiBold
                text={primaryLine}
                style={{
                  color: rawAmount ? theme.colors.textPrimary : theme.colors.textTertiary,
                  textAlign: 'center',
                }}
              />
              <View style={styles.conversionRow}>
                {rawAmount && conversionLine === null && !feeCalcError ? (
                  <AquaSkeleton.Text width={120} />
                ) : conversionLine !== null ? (
                  <AquaText.body1Medium
                    text={conversionLine}
                    style={{
                      color: feeCalcError ? theme.colors.accentDanger : theme.colors.textSecondary,
                      textAlign: 'center',
                    }}
                  />
                ) : null}
              </View>
              {submitError !== null && (
                <AquaText.caption1
                  text={submitError}
                  style={{ color: theme.colors.accentDanger, textAlign: 'center', marginTop: 4 }}
                />
              )}
            </View>
            <TouchableOpacity
              onPress={handleToggleDirection}
              style={[styles.switchButton, { backgroundColor: theme.colors.surfaceSecondary }]}
              accessibilityLabel={t('depixSwapInputDirection')}
            >
              <AquaIcon.switching color={theme.colors.textSecondary} size={18} />
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.numpadContainer}>
          <AquaNumpad
            onKeyPress={handleNumpadKey}
            decimalAllowed={!rawAmount.includes('.')}
            decimalSeparator={getCurrencyFormat(CurrencyCode.BRL).decimalSeparator}
          />
        </View>
      </View>

      <View style={styles.buttonContainer}>
        <AquaButton.primary
          text={t('continueLabel')}
          onPress={handleContinue}
          disabled={!canContinue}
          isLoading={isSubmitting}
        />
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  amountArea: {
    alignSelf: 'stretch',
    alignItems: 'center',
  },
  currencyChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 32,
  },
  switchButton: {
    position: 'absolute',
    right: 0,
    padding: 11,
    borderRadius: 99,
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
    paddingHorizontal: 16,
    paddingBottom: 16,
    paddingTop: 8,
  },
});
