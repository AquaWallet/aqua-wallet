import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { RouteProp, useRoute } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AquaCard, AquaListItem, AquaModalSheet, AquaText, AquaTopAppBar } from '../../components';
import { AquaIcon } from '../../components/Icon';
import { ConfirmationSlider } from '../../components/send/ConfirmationSlider';
import { AquaTransactionSummary } from '../../components/Transaction/AquaTransactionSummary';
import { useSweepKey } from '../../contexts';
import { useBlockNavigation, useLaunchUrl } from '../../hooks';
import { CONFIRMATION_SLIDER_OPTIONS, Routes, useAppNavigation } from '../../navigation';
import type { RootStackParamList } from '../../navigation/types';
import {
  formatFingerprint,
  useApp,
  useErrorMessage,
  useExchangeRate,
  useTranslation,
  useUtils,
  useWallet,
} from '../../services';
import { useChipSweep, useChipSweepFee, zeroChipKey, type ChipKey } from '../../services/pokerchip';
import { useWalletSettings } from '../../services/settings/hooks';
import { blockExplorerTxUrl } from '../../services/settings/types';
import { useAquaTheme } from '../../theme/theme';
import { ChipSweepFeeSection } from './ChipSweepFeeSection';

export const PokerchipSweepScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.POKERCHIP_SWEEP>>();
  const { t } = useTranslation();
  const { format, units } = useUtils();
  const { rate, satoshiToFiat } = useExchangeRate();
  const { formatError, formatErrorDetail } = useErrorMessage();
  const { currentWallet } = useApp();
  const { getReceiveAddress } = useWallet();
  const { take: takeSweepKey, clear: clearSweepKey } = useSweepKey();
  // Reads from this hook are wallet-agnostic; the id only scopes writes, and there are none here.
  const { blockExplorer } = useWalletSettings(currentWallet?.id ?? '');

  const { chip } = route.params;

  // `take` empties the context, so this screen is the key's only owner. The unmount cleanup reads
  // the ref: a setState updater would be dropped after unmount, and the zeroing with it.
  const keyRef = useRef<ChipKey | undefined>(undefined);
  const [key, setKey] = useState<ChipKey | undefined>();
  const [destination, setDestination] = useState<string | undefined>();
  const [destinationFailed, setDestinationFailed] = useState(false);
  const [note, setNote] = useState<string | undefined>();

  const { status, txid, error, canRetry, sweep, retry, dismissFailure } = useChipSweep({
    chip,
    key,
    destination,
    walletId: currentWallet?.id,
    note,
  });

  const feeLocked = status !== 'idle';
  const fee = useChipSweepFee({
    chip,
    key,
    destination,
    walletId: currentWallet?.id,
    frozen: feeLocked,
  });
  const received = fee.received ?? chip.amount;

  const inFlight = status === 'sweeping';

  // Leaving mid-broadcast would hide how it ended, so every removal waits for it, the hardware back
  // included.
  useBlockNavigation(inFlight, CONFIRMATION_SLIDER_OPTIONS);

  const discardKey = useCallback(() => {
    zeroChipKey(keyRef.current);
    keyRef.current = undefined;
    clearSweepKey();
  }, [clearSweepKey]);

  useEffect(() => {
    // Taken in an effect rather than during render: a render that throws before the
    // cleanup is registered would consume the key and leave nothing able to zero it.
    const taken = takeSweepKey();
    keyRef.current = taken;
    setKey(taken);
    return discardKey;
  }, [takeSweepKey, discardKey]);

  useEffect(() => {
    // Nothing signs after a success.
    if (status === 'succeeded') {
      discardKey();
      setKey(undefined);
    }
  }, [status, discardKey]);

  useEffect(() => {
    // Every call hands out a fresh address, so this must run exactly once.
    getReceiveAddress(chip.asset.id).then(result =>
      result ? setDestination(result.address) : setDestinationFailed(true),
    );
  }, [getReceiveAddress, chip.asset.id]);

  const closeToLanding = () => {
    discardKey();
    navigation.popTo(Routes.POKERCHIP);
  };

  const confirm = () => {
    if (fee.feeAmount !== undefined) void sweep(fee.feeAmount);
  };

  const viewInExplorer = useLaunchUrl(
    txid ? blockExplorerTxUrl(blockExplorer, txid, chip.chain) : undefined,
  );

  const failureActions = canRetry
    ? {
        primaryButtonText: t('tryAgain'),
        onPrimaryButtonPress: () => void retry(),
        secondaryButtonText: fee.choice ? t('bitcoinChipChangeFee') : t('close'),
        onSecondaryButtonPress: dismissFailure,
      }
    : { primaryButtonText: t('close'), onPrimaryButtonPress: dismissFailure };

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar
        title={t('bitcoinChipConfirmSweep')}
        showBackButton={!inFlight}
        showCloseButton={!inFlight}
        onBackPressed={() => navigation.goBack()}
        onClose={closeToLanding}
      />

      <ScrollView contentContainerStyle={styles.content}>
        <AquaTransactionSummary
          asset={chip.asset}
          assetTicker={units.getAssetUnitLabel(chip.asset)}
          amountCrypto={format.crypto(received, chip.asset, undefined, { compactStablecoin: true })}
          amountFiat={
            rate !== null && chip.asset.hasFiatRate() ? format.fiat(satoshiToFiat(received)) : ''
          }
        />

        <View style={styles.gap} />

        <AquaCard.surface borderRadius={8} elevation={0}>
          <AquaListItem
            title={t('recipient')}
            titleTrailing={currentWallet?.name}
            subtitleTrailing={formatFingerprint(currentWallet?.id ?? '')}
            iconLeading={AquaIcon.wallet({ size: 24, color: theme.colors.textPrimary })}
          />
          <AquaListItem
            title={t('addNote')}
            subtitle={note}
            iconLeading={AquaIcon.edit({ size: 24, color: theme.colors.textPrimary })}
            iconTrailing={AquaIcon.chevronRight({
              size: 18,
              color: theme.colors.textSecondary,
            })}
            onTap={
              feeLocked
                ? undefined
                : () => navigation.navigate(Routes.ADD_NOTE, { initialNote: note, onSave: setNote })
            }
          />
        </AquaCard.surface>

        {!destinationFailed && <ChipSweepFeeSection chip={chip} fee={fee} locked={feeLocked} />}

        {destinationFailed && (
          <AquaText.caption1
            text={t('bitcoinChipNoDestination')}
            color={theme.colors.accentDanger}
            style={styles.problem}
          />
        )}
      </ScrollView>

      <View style={styles.slider}>
        <ConfirmationSlider
          text={t('bitcoinChipSlideToSweep')}
          onConfirm={confirm}
          sliderState={inFlight ? 'inProgress' : 'initial'}
          enabled={
            status === 'idle' &&
            fee.feeAmount !== undefined &&
            destination !== undefined &&
            !!key &&
            !!currentWallet
          }
        />
      </View>

      {status === 'succeeded' && (
        <AquaModalSheet
          visible
          onClose={closeToLanding}
          title={t('bitcoinChipSweepComplete')}
          message={t('bitcoinChipSweepSuccessful')}
          icon={<AquaIcon.checkCircle color={theme.colors.textInverse} size={24} />}
          iconVariant="success"
          primaryButtonText={t('gotIt')}
          onPrimaryButtonPress={closeToLanding}
          secondaryButtonText={txid ? t('commonSwapViewReceipt') : undefined}
          onSecondaryButtonPress={txid ? viewInExplorer : undefined}
        />
      )}

      {status === 'failed' && (
        <AquaModalSheet
          visible
          onClose={dismissFailure}
          title={t('bitcoinChipSweepFailed')}
          message={formatError(error)}
          expandableDetails={formatErrorDetail(error)}
          icon={<AquaIcon.warning color={theme.colors.textInverse} size={24} />}
          iconVariant="warning"
          {...failureActions}
        />
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    padding: 16,
  },
  gap: {
    height: 16,
  },
  problem: {
    marginTop: 12,
  },
  slider: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 32,
  },
});
