import React, { useCallback, useMemo } from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';
import { AquaButton } from '../../components/Button/AquaButton';
import { AmountInput } from '../../components/send/AmountInput';
import { AquaNumpad } from '../../components/send/AquaNumpad';
import { SendMaxButton } from '../../components/send/SendMaxButton';
import { UnitCurrencyChip } from '../../components/send/UnitCurrencyChip';
import { AquaCard } from '../../components/Card/AquaCard';
import { AquaText } from '../../components/Text/AquaText';
import { AquaIcon } from '../../components/Icon';
import { AquaListItem } from '../../components/ListItem/AquaListItem';
import { SwapProviderSelector } from '../../components/send/SwapProviderSelector';
import { useSwapProviderRows } from '../../components/swap/useSwapProviderRows';
import { useAquaToast } from '../../components';
import {
  Asset,
  AssetId,
  useExchangeRate,
  useUtils,
  useTranslation,
  useBalance,
  useSpendableBalance,
  useAmountInput,
  useAmountValidation,
  useCrossChainProviderSelection,
  DisplayUnit,
  CurrencyCode,
  useLnSendLimits,
  ServiceType,
  useErrorMessage,
  getLnProviderName,
  LnSwapKind,
} from '../../services';
import type { CryptoFormatOptions } from '../../services';
import type { LnurlPayParams } from '../../services/lightning/lnurl.types';
import type { NumpadKey } from '../../types/numpad';
import { useClipboard } from '../../hooks';
import { logger } from '../../utils/logger';
import { useAppNavigation, Routes } from '../../navigation';
import { getOnChainDustMinimum } from '../../services/wallet/dustLimits';
import { isSweepCapableAsset } from './sendMax';
import { useSendMax } from './useSendMax';

const LOG_TAG = 'SendAmountPage';

const BALANCE_FORMAT: CryptoFormatOptions = { compactStablecoin: true, revealFullPrecision: true };

export interface SendAssetAmountPageProps {
  asset: Asset;
  displayAsset?: Asset;
  /** Recipient address — needed to estimate the on-chain fee for Send Max */
  address?: string;
  onContinue: (
    amount: number,
    isSendAll: boolean,
    selectedUnit: DisplayUnit,
    currency: CurrencyCode,
    serviceType?: ServiceType,
  ) => void;
  /** Lightning submarine swap (L-BTC → Lightning) */
  isLightningSend?: boolean;
  /** Cross-chain send (L-USDt → alt-USDt via SideShift/Changelly) */
  isCrossChainSend?: boolean;
  /** The alt-USDt delivery target (e.g., USDT_ETH) — needed for limit fetching */
  deliverAsset?: Asset;
  lnurlPayParams?: LnurlPayParams;
  /** True while the screen resolves the LNURL invoice after Continue (disables CTA) */
  isResolving?: boolean;
}

/**
 * Amount entry shared by three mutually exclusive send types — on-chain, Lightning,
 * and cross-chain — each with its own min/max bound source (dust floor, Boltz∩LNURL
 * limits, or provider range). Only on-chain Send Max is a greedy sweep (`isSweepSend`);
 * Lightning/cross-chain "max" is an exact clamped amount and must never set send-all.
 */
export const SendAssetAmountPage: React.FC<SendAssetAmountPageProps> = ({
  asset,
  displayAsset,
  address,
  onContinue,
  isLightningSend = false,
  isCrossChainSend = false,
  deliverAsset,
  lnurlPayParams,
  isResolving = false,
}) => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { rate } = useExchangeRate();
  const { format, units, validate } = useUtils();
  const { t } = useTranslation();
  const { showToast } = useAquaToast();
  const { formatError } = useErrorMessage();

  const {
    options: providerOptions,
    status: providerStatus,
    selectedServiceType,
    selectedOption,
    selectProvider,
  } = useCrossChainProviderSelection({
    direction: 'send',
    altAssetId: isCrossChainSend ? deliverAsset?.id : undefined,
  });

  const isLoadingProviders = providerStatus === 'loading';
  const isProviderOffline = providerStatus === 'offline';
  const hasProviderError = providerStatus === 'error' || isProviderOffline;

  const { fees: submarineFees, getLightningSendLimits } = useLnSendLimits();
  // Label uses the display balance; validation and Send Max use the spendable one
  const balance = useBalance(asset);
  const spendableBalance = useSpendableBalance(asset);

  const lusdtAsset = Asset.fromId(AssetId.USDT_LIQUID);

  // Null, not 0: until a provider resolves there is no bound to validate against.
  const crossChainMin = selectedOption?.minAmount ?? null;
  const crossChainMax = selectedOption?.maxAmount ?? null;

  const { minSats: effectiveLightningMin, maxSats: effectiveLightningMax } =
    getLightningSendLimits(lnurlPayParams);

  const { rows: providerRows, describe: describeProvider } = useSwapProviderRows(
    providerOptions,
    lusdtAsset,
  );

  const amountInput = useAmountInput({ asset, displayAsset });

  const {
    displayAmount,
    selection,
    amount,
    conversionAmount,
    fiatBounds,
    decimalAllowed,
    isSendAll,
    selectedUnit,
    selectedCurrency,
    decimalSeparator,
    inputMode,
    handleNumpadKey,
    handleClear,
    handleSetMax,
    handleSelectionChange,
    handleToggleInputMode,
    handleUnitChange,
    setAmount,
  } = amountInput;

  const {
    requestSendMax,
    invalidateSendMax,
    isEstimating: isEstimatingMax,
  } = useSendMax({ asset, address, balance: spendableBalance });

  // Manual input supersedes a pending Send Max estimate.
  const handleNumpadKeyInput = useCallback(
    (key: NumpadKey) => {
      invalidateSendMax();
      handleNumpadKey(key);
    },
    [invalidateSendMax, handleNumpadKey],
  );

  const handleClearInput = useCallback(() => {
    invalidateSendMax();
    handleClear();
  }, [invalidateSendMax, handleClear]);

  const handlePasteAmount = useCallback(
    (sats: number) => {
      invalidateSendMax();
      setAmount(sats);
    },
    [invalidateSendMax, setAmount],
  );

  const handleToggleInput = useCallback(() => {
    invalidateSendMax();
    handleToggleInputMode();
  }, [invalidateSendMax, handleToggleInputMode]);

  const {
    clipboardValue: clipboardAmount,
    clipboardDisplay,
    handlePaste: handlePasteFromClipboard,
  } = useClipboard({
    validate: (text: string) =>
      validate.clipboardAmount(text, asset, selectedUnit, selectedCurrency),
    onPaste: handlePasteAmount,
  });

  const selectedDisplay = selectedOption ? describeProvider(selectedOption) : null;

  // Active min/max bounds for this send type (smallest units):
  //  - Lightning: Boltz submarine limits ∩ LNURL-pay range
  //  - Cross-chain: the selected provider's range (null until a provider resolves)
  //  - On-chain: dust floor (546 sats / 100 L-sats / 546 units for other Liquid assets)
  const activeMin = isLightningSend
    ? effectiveLightningMin
    : isCrossChainSend
    ? crossChainMin
    : getOnChainDustMinimum(asset);
  const activeMax = isLightningSend
    ? effectiveLightningMax
    : isCrossChainSend
    ? crossChainMax
    : null;

  // Lightning shows the bound as BTC (display asset), not L-BTC; others use the funding asset.
  const boundAsset = isLightningSend ? displayAsset ?? asset : asset;

  const {
    isValid: amountIsValid,
    reason: amountErrorReason,
    balanceOverride,
  } = useAmountValidation({
    amount,
    balance: spendableBalance,
    min: activeMin,
    max: activeMax,
    target: {
      kind: 'crypto',
      asset: boundAsset,
      displayUnit: selectedUnit,
      currency: selectedCurrency,
    },
    fiatBounds,
    balanceFormat: BALANCE_FORMAT,
  });

  // Cross-chain can't validate against a provider range until one is selected — treat as "not ready"
  // (button disabled, no error). The balance check inside the hook still takes priority.
  const isValid = amountIsValid && !(isCrossChainSend && !selectedOption);

  // Amount errors show inline, never on the button: a cross-chain bound turns the Range line red,
  // any other bound turns the card's Min/Max line red, and missing funds turns the balance red.
  const isRangeError =
    isCrossChainSend &&
    (amountErrorReason === 'belowMinimum' || amountErrorReason === 'aboveMaximum');
  const amountErrorText = isRangeError ? undefined : balanceOverride;

  // Asset used for visual display (icon/ticker) — Lightning shows ⚡ + "BTC", others use balance asset
  const chipAsset = displayAsset ?? asset;

  const shouldShowUseAllFunds =
    isSweepCapableAsset(asset) && !isLightningSend && !isCrossChainSend && spendableBalance > 0;

  const isSweepSend = !isLightningSend && !isCrossChainSend;

  // Unpriced assets (stablecoins) have no fiat conversion, and a cross-chain send fixes the currency.
  const shouldShowCurrencyChip = rate !== null && chipAsset.hasFiatRate() && !isCrossChainSend;

  const shouldShowFiatToggle = rate !== null && asset.isBtcLike();

  const handleSendMax = useCallback(async () => {
    try {
      const result = await requestSendMax();
      if (!result) return; // superseded by manual input or unmount

      handleSetMax(result.amount);

      if (result.belowMin) {
        // Validation shows the below-minimum error; don't auto-continue.
        logger.warn(LOG_TAG, 'Send Max below active minimum — not auto-continuing');
        return;
      }

      onContinue(result.amount, isSweepSend, selectedUnit, selectedCurrency, selectedServiceType);
    } catch (err) {
      logger.warn(LOG_TAG, 'Send Max fee estimate failed', err);
      showToast(formatError(err));
    }
  }, [
    requestSendMax,
    handleSetMax,
    onContinue,
    showToast,
    formatError,
    isSweepSend,
    selectedUnit,
    selectedCurrency,
    selectedServiceType,
  ]);

  // Leaving for the selection screen supersedes a pending Send Max estimate.
  const handleUnitCurrencyTap = useCallback(() => {
    invalidateSendMax();
    navigation.navigate(Routes.UNIT_CURRENCY_SELECTION, {
      asset: chipAsset,
      currentUnit: selectedUnit,
      currentCurrency: selectedCurrency,
      onSelect: (unit: DisplayUnit, currencyCode: CurrencyCode) => {
        handleUnitChange(unit, currencyCode);
      },
    });
  }, [invalidateSendMax, navigation, chipAsset, selectedUnit, selectedCurrency, handleUnitChange]);

  const handleContinue = useCallback(() => {
    if (isValid) {
      onContinue(
        amount,
        isSendAll && isSweepSend,
        selectedUnit,
        selectedCurrency,
        selectedServiceType,
      );
    }
  }, [
    isValid,
    amount,
    isSendAll,
    isSweepSend,
    selectedUnit,
    selectedCurrency,
    onContinue,
    selectedServiceType,
  ]);

  const balanceDisplay = useMemo(() => {
    return format.crypto(balance, asset, selectedUnit, BALANCE_FORMAT, selectedCurrency);
  }, [balance, asset, format, selectedUnit, selectedCurrency]);

  const providerErrorText = isProviderOffline
    ? t('connectionStatusOffline')
    : t('sendFailedToLoadProviders');
  const ctaText = hasProviderError ? providerErrorText : t('next');

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={{ height: 12 }} />

        {/* Top Row: Use All Funds + Currency Toggle — hidden with its spacer, else a blank gap */}
        {(shouldShowUseAllFunds || shouldShowCurrencyChip) && (
          <>
            <View style={styles.topRow}>
              {shouldShowUseAllFunds ? (
                <SendMaxButton onPress={handleSendMax} disabled={isEstimatingMax} />
              ) : (
                <View />
              )}

              {shouldShowCurrencyChip && (
                <UnitCurrencyChip
                  asset={chipAsset}
                  currencyCode={selectedCurrency}
                  selectedUnit={selectedUnit}
                  onTap={handleUnitCurrencyTap}
                />
              )}
            </View>

            <View style={{ height: 14 }} />
          </>
        )}

        <AquaCard.surface elevation={4} borderRadius={8}>
          <AmountInput
            value={displayAmount}
            asset={chipAsset}
            ticker={units.getAssetUnitLabel(chipAsset, selectedUnit)}
            balance={balanceDisplay}
            balanceOverride={amountErrorText}
            conversionAmount={conversionAmount}
            error={amountErrorText}
            inputMode={inputMode}
            currencyCode={selectedCurrency}
            selection={selection}
            isSwapable={shouldShowFiatToggle}
            onSelectionChange={handleSelectionChange}
            onClear={handleClearInput}
            onInputTypeSwap={handleToggleInput}
          />
        </AquaCard.surface>

        {isCrossChainSend && selectedDisplay?.rangeWithLabel ? (
          <>
            <View style={{ height: spacing.s }} />
            <AquaText.caption1Medium
              text={selectedDisplay.rangeWithLabel}
              color={isRangeError ? theme.colors.accentDanger : theme.colors.textSecondary}
            />
          </>
        ) : null}

        {clipboardAmount !== null && (
          <AquaCard.surface borderRadius={8} elevation={0} style={styles.clipboardCard}>
            <AquaListItem
              title={t('sendAssetScreenClipboardTitle')}
              subtitle={clipboardDisplay}
              iconTrailing={<AquaIcon.paste size={18} color={theme.colors.textSecondary} />}
              onTap={handlePasteFromClipboard}
            />
          </AquaCard.surface>
        )}

        {isLightningSend && (
          <AquaCard.surface borderRadius={8} elevation={0} style={styles.boltzFeeCard}>
            <AquaListItem
              title={getLnProviderName(LnSwapKind.SUBMARINE)}
              titleTrailing={t('sendBoltzFeePercent', {
                percent: format.percent(submarineFees.percentageFee * 100),
              })}
              titleTrailingColor={theme.colors.textSecondary}
            />
          </AquaCard.surface>
        )}

        <View style={styles.spacer} />

        {isCrossChainSend && (
          <SwapProviderSelector
            options={providerRows}
            selectedServiceType={selectedServiceType}
            isLoading={isLoadingProviders}
            onSelect={selectProvider}
          />
        )}

        <AquaNumpad
          onKeyPress={handleNumpadKeyInput}
          decimalAllowed={decimalAllowed}
          decimalSeparator={decimalSeparator}
        />

        <View style={{ height: 16 }} />

        {/* Continue Button — shows validation error in text (matches SwapTab pattern) */}
        <AquaButton.primary
          text={ctaText}
          onPress={handleContinue}
          disabled={!isValid || hasProviderError || isResolving}
          isLoading={isResolving}
        />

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
  spacer: {
    flex: 1,
  },
  clipboardCard: {
    marginTop: 24,
  },
  boltzFeeCard: {
    marginTop: 12,
  },
});
