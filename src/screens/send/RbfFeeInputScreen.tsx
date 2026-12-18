import React, { useState, useCallback, useMemo } from 'react';
import { View, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { RootStackParamList } from '../../navigation/types';
import { useAquaTheme } from '../../theme/theme';
import { useAppNavigation, Routes } from '../../navigation';
import {
  useExchangeRate,
  useFeeRateInput,
  useRbf,
  useUtils,
  useTranslation,
  useWallet,
  AssetId,
  Asset,
  buildGhostSendTransaction,
} from '../../services';
import { AquaTopAppBar } from '../../components/AppBar/AquaTopAppBar';
import { FeeRateInputPanel } from '../../components/send/FeeRateInputPanel';
import {
  ConfirmationSlider,
  ConfirmationSliderState,
} from '../../components/send/ConfirmationSlider';
import { AquaModalSheet } from '../../components/Modal/AquaModalSheet';
import { AquaIcon } from '../../components/Icon';
import { AquaText } from '../../components/Text/AquaText';
import { logger } from '../../utils/logger';

const LOG_TAG = 'RbfFeeInput';

type RbfResult =
  | { type: 'success'; newTxHash: string }
  | { type: 'insufficientFunds' }
  | { type: 'error'; message: string };

export const RbfFeeInputScreen: React.FC = () => {
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.RBF_FEE_INPUT>>();
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { satoshiToFiat, rate } = useExchangeRate();
  const { format, displayUnit } = useUtils();
  const { t } = useTranslation();
  const { getOriginalTransaction, sendRbfTransaction } = useRbf();
  const { refetch } = useWallet();

  const { transactionId } = route.params;

  // Snapshot of original tx info — captured once on mount.
  // Cached read from walletService.transactions; we don't want it changing
  // mid-flow if a background refresh occurs.
  const txInfo = useMemo(
    () => getOriginalTransaction(transactionId),
    [getOriginalTransaction, transactionId],
  );

  const minFeeRate = txInfo?.minFeeRate ?? 1;
  const transactionVsize = txInfo?.vsize ?? 0;

  const [sliderState, setSliderState] = useState<ConfirmationSliderState>('initial');
  const [rbfResult, setRbfResult] = useState<RbfResult | null>(null);

  const {
    feeRateInput,
    feeRate,
    feeAmount,
    isBelowMinimum,
    isValid,
    fiatFeeDisplay,
    handleKeyPress,
  } = useFeeRateInput({ vsize: transactionVsize, minFeeRate });

  const isBroadcasting = sliderState === 'inProgress';
  const isConfirmEnabled = isValid && !isBroadcasting;

  const handleConfirm = useCallback(async () => {
    if (!isConfirmEnabled) return;

    setSliderState('inProgress');

    try {
      logger.log(LOG_TAG, `Submitting RBF: txHash=${transactionId}, feeRate=${feeRate} Sat/vB`);

      const { newTxHash } = await sendRbfTransaction({
        txHash: transactionId,
        feeRate,
      });

      logger.log(LOG_TAG, `RBF success: newTxHash=${newTxHash}`);

      // Refresh the cached balance/transaction list now — otherwise the replaced tx and
      // stale balance linger in every screen that reads from it until a manual pull-to-refresh.
      try {
        await refetch();
      } catch (refreshError) {
        logger.error(LOG_TAG, 'Failed to refresh wallet after RBF:', refreshError);
      }

      setSliderState('completed');
      setRbfResult({ type: 'success', newTxHash });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logger.error(LOG_TAG, 'RBF failed:', error);
      // Reset slider so user can try again after dismissing the modal
      setSliderState('initial');
      if (message.includes('id_insufficient_funds')) {
        setRbfResult({ type: 'insufficientFunds' });
      } else {
        setRbfResult({ type: 'error', message });
      }
    }
  }, [isConfirmEnabled, transactionId, feeRate, sendRbfTransaction, refetch]);

  const handleBack = useCallback(() => {
    navigation.goBack();
  }, [navigation]);

  const handleSuccessGotIt = useCallback(() => {
    setRbfResult(null);
    navigation.reset({ index: 0, routes: [{ name: Routes.HOME }] });
  }, [navigation]);

  const handleSuccessViewReceipt = useCallback(() => {
    if (rbfResult?.type !== 'success' || !txInfo) {
      setRbfResult(null);
      navigation.reset({ index: 0, routes: [{ name: Routes.HOME }] });
      return;
    }

    const asset = Asset.fromId(AssetId.BTC);
    const newTxHash = rbfResult.newTxHash;
    const recipientAmount = Math.max(0, Math.abs(txInfo.amount) - txInfo.fee);
    const newFee = feeAmount;

    // Same ghost-row builder SendSuccessContent uses — keeps sign/formatting
    // logic for a pending SEND row in one place.
    const transaction = buildGhostSendTransaction({
      txHash: newTxHash,
      asset,
      recipientAmount,
      address: txInfo.receiveAddress,
      timestamp: Date.now(),
      displayUnit,
      rate,
      feeAmount: newFee,
      feeFormatted: format.crypto(newFee, asset, undefined, { withTicker: true }),
      feeAmountFiat: rate ? format.fiat(satoshiToFiat(newFee)) : undefined,
    });

    setRbfResult(null);
    navigation.reset({
      index: 1,
      routes: [
        { name: Routes.HOME },
        {
          name: Routes.ASSET_TRANSACTION_DETAILS,
          params: { transaction },
        },
      ],
    });
  }, [navigation, rbfResult, txInfo, feeAmount, format, rate, satoshiToFiat, displayUnit]);

  const handleInsufficientFundsOk = useCallback(() => {
    setRbfResult(null);
  }, []);

  const handleErrorGotIt = useCallback(() => {
    setRbfResult(null);
    navigation.reset({
      index: 1,
      routes: [
        { name: Routes.HOME },
        { name: Routes.ASSET_TRANSACTIONS, params: { assetId: AssetId.BTC } },
      ],
    });
  }, [navigation]);

  if (!txInfo) {
    return (
      <SafeAreaView
        style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
        edges={['bottom']}
      >
        <AquaTopAppBar title={t('increaseFee')} showBackButton={true} onBackPressed={handleBack} />
        <View style={styles.errorContainer}>
          <AquaText.body1Medium
            text={t('rbfTransactionNotEligible')}
            style={{ color: theme.colors.accentDanger, textAlign: 'center' }}
          />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['bottom']}
    >
      <AquaTopAppBar title={t('increaseFee')} showBackButton={true} onBackPressed={handleBack} />

      <View style={styles.content}>
        <FeeRateInputPanel
          feeRateInput={feeRateInput}
          fiatFeeDisplay={fiatFeeDisplay}
          isBelowMinimum={isBelowMinimum}
          minFeeRate={minFeeRate}
          onKeyPress={handleKeyPress}
        />

        <View style={styles.sliderContainer}>
          <ConfirmationSlider
            text={t('slideToIncreaseFee')}
            onConfirm={handleConfirm}
            enabled={isConfirmEnabled}
            sliderState={sliderState}
          />
        </View>
      </View>

      <AquaModalSheet
        visible={rbfResult?.type === 'success'}
        onClose={handleSuccessGotIt}
        title={t('feeIncreased')}
        message={t('rbfFeeIncreasedMessage')}
        primaryButtonText={t('gotIt')}
        onPrimaryButtonPress={handleSuccessGotIt}
        secondaryButtonText={t('commonSwapViewReceipt')}
        onSecondaryButtonPress={handleSuccessViewReceipt}
        icon={<AquaIcon.checkCircle color={theme.colors.textInverse} size={24} />}
        iconVariant="info"
        isDismissible={false}
      />

      <AquaModalSheet
        visible={rbfResult?.type === 'insufficientFunds'}
        onClose={handleInsufficientFundsOk}
        title={t('insufficientFundsTitle')}
        message={t('rbfInsufficientFundsMessage')}
        primaryButtonText={t('ok')}
        onPrimaryButtonPress={handleInsufficientFundsOk}
        icon={<AquaIcon.warning color={theme.colors.textInverse} size={24} />}
        iconVariant="warning"
        isDismissible={false}
      />

      <AquaModalSheet
        visible={rbfResult?.type === 'error'}
        onClose={handleErrorGotIt}
        title={t('rbfFeeIncreaseFailed')}
        message={t('somethingWentWrong')}
        expandableDetails={rbfResult?.type === 'error' ? rbfResult.message : undefined}
        primaryButtonText={t('gotIt')}
        onPrimaryButtonPress={handleErrorGotIt}
        icon={<AquaIcon.warning color={theme.colors.textInverse} size={24} />}
        iconVariant="warning"
        isDismissible={false}
      />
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
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 32,
  },
  sliderContainer: {
    marginTop: 16,
    marginBottom: 12,
  },
});
