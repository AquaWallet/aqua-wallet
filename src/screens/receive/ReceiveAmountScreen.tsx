/**
 * - Standard assets: amount is optional, only used to encode a BIP21 URI in the QR code.
 * - Lightning / cross-chain (alt-USDt): amount is mandatory and bounded by provider
 *   min/max limits (Boltz reverse-swap limits for Lightning, route params for cross-chain).
 */

import React, { useCallback, useMemo, useEffect } from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAquaTheme } from '../../theme/theme';
import { AquaTopAppBar } from '../../components/AppBar/AquaTopAppBar';
import { AquaButton } from '../../components/Button/AquaButton';
import { AquaText } from '../../components/Text/AquaText';
import { AmountInput } from '../../components/send/AmountInput';
import { AquaNumpad } from '../../components/send/AquaNumpad';
import { UnitCurrencyChip } from '../../components/send/UnitCurrencyChip';
import { AquaCard } from '../../components/Card/AquaCard';
import { AquaSkeleton } from '../../components/AquaSkeleton';
import { AquaChipLabel } from '../../components/ChipLabel';
import { LnReceiveModeSwitcher } from '../../components/receive/LnReceiveModeSwitcher';
import { useAppNavigation, Routes, popToScreen } from '../../navigation';
import {
  useExchangeRate,
  useUtils,
  useLnReceiveLimits,
  useAmountInput,
  useReceiveAmountValidation,
  AssetId,
  DisplayUnit,
  Asset,
  useTranslation,
} from '../../services';
import type { CurrencyCode } from '../../services';
import { logger } from '../../utils/logger';
import { useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { RootStackParamList } from '../../navigation/types';

const LOG_TAG = 'ReceiveAmountScreen';

export const ReceiveAmountScreen: React.FC = () => {
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.RECEIVE_AMOUNT>>();
  const {
    assetId,
    initialAmount,
    minAmount: paramMinAmount,
    maxAmount: paramMaxAmount,
    isAmountCompulsory,
    autoCopy,
  } = route.params;
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const asset = Asset.fromId(assetId);
  const { rate } = useExchangeRate();
  const { format, units } = useUtils();
  const { t } = useTranslation();

  const {
    isLoading: isLoadingLimits,
    isLive: areLightningLimitsLive,
    getLightningReceiveLimits,
  } = useLnReceiveLimits();

  const isLightning = asset.isLightning();
  const isCrossChain = asset.isAltUsdt();

  // Cross-chain limits come from the provider range resolved before this screen opens, so
  // absent limits are a broken entry rather than an amount that happens to be unbounded.
  const missingCrossChainLimits =
    isCrossChain && (paramMinAmount === undefined || paramMaxAmount === undefined);

  const lightningReceiveLimits = isLightning ? getLightningReceiveLimits() : null;
  const minAmount = lightningReceiveLimits ? lightningReceiveLimits.minSats : paramMinAmount;
  const maxAmount = lightningReceiveLimits ? lightningReceiveLimits.maxSats : paramMaxAmount;
  // The compiled-in fallback is not the provider's range, so it is neither shown nor enforced.
  const hasLimits = isLightning
    ? !isLoadingLimits && areLightningLimitsLive
    : isCrossChain && !missingCrossChainLimits;

  // Asset used for formatting limits display (cross-chain limits are in the send asset)
  const limitsAsset = isCrossChain ? asset : Asset.fromId(AssetId.LBTC);

  const amountInput = useAmountInput({ asset });

  const {
    displayAmount,
    rawAmount,
    amount: amount,
    conversionAmount,
    selection,
    decimalAllowed,
    selectedUnit,
    selectedCurrency,
    decimalSeparator,
    inputMode,
    handleNumpadKey,
    handleClear,
    handleSelectionChange,
    handleToggleInputMode,
    handleUnitChange,
  } = amountInput;

  const validationError = useReceiveAmountValidation({
    amount,
    asset,
    displayUnit: selectedUnit,
    minAmount,
    maxAmount,
    hasLimits,
  });

  // Blocks Continue: an unbounded cross-chain amount would only fail at the provider.
  const error = missingCrossChainLimits ? t('receiveUnexpectedError') : validationError;

  useEffect(() => {
    if (missingCrossChainLimits) {
      logger.error(LOG_TAG, 'Cross-chain limits missing from route params');
    }
  }, [missingCrossChainLimits]);

  useEffect(() => {
    if (initialAmount !== undefined && initialAmount > 0) {
      amountInput.setAmount(initialAmount);
    }
  }, []);

  // Only the crypto label: AmountInput's own chip substitutes the currency in fiat mode.
  const ticker = units.getAssetUnitLabel(asset, selectedUnit);

  const shouldShowCurrencyChip = rate !== null && !asset.isAnyUsdt();

  const shouldShowFiatToggle = rate !== null && asset.isBtcLike();

  const handleUnitCurrencyTap = useCallback(() => {
    navigation.navigate(Routes.UNIT_CURRENCY_SELECTION, {
      asset: asset,
      currentUnit: selectedUnit,
      currentCurrency: selectedCurrency,
      onSelect: (unit: DisplayUnit, currencyCode: CurrencyCode) => {
        handleUnitChange(unit, currencyCode);
      },
    });
  }, [navigation, asset, selectedUnit, selectedCurrency, handleUnitChange]);

  const handleSave = useCallback(() => {
    if (amount === 0 || error) return;

    logger.log(LOG_TAG, `Amount saved: ${rawAmount} ${ticker} (${amount} smallest unit)`);

    const params = {
      assetId,
      amount: amount,
      inputUnit: selectedUnit,
      inputCurrency: selectedCurrency,
      autoCopy,
    };

    if (isAmountCompulsory) {
      // Lightning/cross-chain: RECEIVE_ASSET not yet in stack, replace current screen
      navigation.replace(Routes.RECEIVE_ASSET, params);
    } else {
      // Standard flow: pop back to the existing RECEIVE_ASSET and update its params
      navigation.dispatch(popToScreen(Routes.RECEIVE_ASSET, params));
    }
  }, [
    rawAmount,
    ticker,
    amount,
    error,
    navigation,
    assetId,
    isAmountCompulsory,
    selectedUnit,
    selectedCurrency,
    autoCopy,
  ]);

  const handleBack = useCallback(() => {
    navigation.goBack();
  }, [navigation]);

  const isSaveEnabled =
    !!rawAmount && rawAmount !== '0' && rawAmount !== '0.' && !error && amount > 0;

  const screenTitle = isLightning ? t('boltzInvoiceAmount') : t('setAmount');

  const buttonText = isLightning
    ? t('receiveGenerateInvoice')
    : isCrossChain
    ? t('continueLabel')
    : t('save');

  const limitsDisplay = useMemo(() => {
    if (!hasLimits || !minAmount || !maxAmount) return undefined;
    let shownMin = minAmount;
    let shownMax = maxAmount;
    if (limitsAsset.isStablecoin()) {
      const cent = units.convertToSmallestUnit(0.01, limitsAsset);
      shownMin = Math.ceil(minAmount / cent) * cent;
      shownMax = Math.floor(maxAmount / cent) * cent;
    }
    const compact = { compactStablecoin: true };
    const min = format.crypto(shownMin, limitsAsset, selectedUnit, compact);
    const max = format.crypto(shownMax, limitsAsset, selectedUnit, compact);
    const unitLabel = units.getAssetUnitLabel(asset, selectedUnit);
    return t('receiveAmountRange', { min, max, unit: unitLabel });
  }, [hasLimits, minAmount, maxAmount, asset, format, selectedUnit, units, limitsAsset, t]);

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar title={screenTitle} onBackPressed={handleBack} />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={{ height: 22 }} />

        {/* Currency Toggle (right aligned) — hidden with its spacer, else a blank gap */}
        {shouldShowCurrencyChip && (
          <>
            <View style={styles.topRow}>
              <View />
              <UnitCurrencyChip
                asset={asset}
                currencyCode={selectedCurrency}
                selectedUnit={selectedUnit}
                showUnit={asset.isBtcLike()}
                onTap={handleUnitCurrencyTap}
              />
            </View>

            <View style={{ height: 16 }} />
          </>
        )}

        <AquaCard.surface elevation={4} borderRadius={8}>
          <AmountInput
            value={displayAmount}
            asset={asset}
            ticker={ticker}
            conversionAmount={conversionAmount}
            showBalance={false}
            isSwapable={shouldShowFiatToggle}
            inputMode={inputMode}
            currencyCode={selectedCurrency}
            selection={selection}
            onSelectionChange={handleSelectionChange}
            onClear={handleClear}
            onInputTypeSwap={handleToggleInputMode}
          />
        </AquaCard.surface>

        {(isLightning || isCrossChain) && (
          <View style={styles.limitsRow}>
            {isLightning && isLoadingLimits ? (
              <AquaSkeleton.Group>
                <AquaSkeleton.Text width={240} />
              </AquaSkeleton.Group>
            ) : (
              <AquaText.body2Medium
                text={limitsDisplay || ''}
                style={{ color: theme.colors.textSecondary }}
              />
            )}
          </View>
        )}

        {isLightning && (
          <View style={styles.modeSwitcherContainer}>
            <LnReceiveModeSwitcher mode="invoice" />
          </View>
        )}

        <View style={styles.spacer} />

        {error && <AquaChipLabel message={error} variant="error" style={{ marginBottom: 16 }} />}

        <AquaNumpad
          onKeyPress={handleNumpadKey}
          decimalAllowed={decimalAllowed}
          decimalSeparator={decimalSeparator}
        />

        <View style={{ height: 16 }} />

        <AquaButton.primary text={buttonText} onPress={handleSave} disabled={!isSaveEnabled} />

        <View style={{ height: 10 }} />
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 16,
    flexGrow: 1,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  limitsRow: {
    marginTop: 12,
    alignItems: 'center',
  },
  spacer: {
    flex: 1,
  },
  modeSwitcherContainer: {
    marginTop: 24,
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
  },
});
