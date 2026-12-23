import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Clipboard from '@react-native-clipboard/clipboard';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';
import { AquaTopAppBar } from '../../components/AppBar/AquaTopAppBar';
import { ReceiveQRCard, ReceiveQRCardRef } from '../../components/receive/ReceiveQRCard';
import { ReceiveActionList } from '../../components/receive/ReceiveActionList';
import { ReceiveBottomNav } from '../../components/receive/ReceiveBottomNav';
import { ReceiveAddressErrorState } from '../../components/receive/ReceiveErrorState';
import { EmptyListState } from '../../components/EmptyListState/EmptyListState';
import { AquaButton } from '../../components/Button/AquaButton';
import { AquaIcon } from '../../components/Icon';
import { ReceiveLightningContent } from './ReceiveLightningContent';
import { ReceiveLightningAddressContent } from './ReceiveLightningAddressContent';
import { ReceiveCrossChainContent } from './ReceiveCrossChainContent';
import { useAppNavigation, Routes } from '../../navigation';
import {
  useWallet,
  Asset,
  DisplayUnit,
  useUtils,
  useAddressValidator,
  useAppSettings,
  useCrossChainProviderSelection,
  useLightningAddress,
  useTranslation,
} from '../../services';
import { logger } from '../../utils/logger';
import { useRoute, useFocusEffect } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { RootStackParamList } from '../../navigation/types';
import { AquaText, useAquaToast } from '../../components';

const LOG_TAG = 'ReceiveAssetScreen';

export const ReceiveAssetScreen: React.FC = () => {
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.RECEIVE_ASSET>>();
  const {
    assetId,
    amount: paramAmount,
    inputUnit: paramInputUnit,
    inputCurrency: paramInputCurrency,
    autoCopy,
  } = route.params;
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { getReceiveAddress } = useWallet();
  const { displayUnit: settingsDisplayUnit, currency: settingsCurrency } = useUtils();
  const { showToast } = useAquaToast();
  const { createReceiveUri } = useAddressValidator();
  const { directPegInEnabled } = useAppSettings();
  const { t } = useTranslation();
  const asset = Asset.fromId(assetId);
  const lnAddress = useLightningAddress();

  const [address, setAddress] = useState<string>('');
  const [addressFailed, setAddressFailed] = useState(false);
  const [amount, setAmount] = useState<number | undefined>(paramAmount);
  const [inputUnit, setInputUnit] = useState<DisplayUnit>(paramInputUnit ?? settingsDisplayUnit);
  const [inputCurrency, setInputCurrency] = useState(paramInputCurrency ?? settingsCurrency);
  const [isLoading, setIsLoading] = useState(true);
  // When lnAddress is available, default to showing it; user can toggle to invoice mode
  const [preferInvoice, setPreferInvoice] = useState(false);
  const [crossChainHasError, setCrossChainHasError] = useState(false);

  // If user tapped "Switch to Invoice" and went to ReceiveAmountScreen but pressed Back
  // without entering an amount, reset to address mode to avoid a blank/broken state.
  useFocusEffect(
    useCallback(() => {
      if (preferInvoice && !paramAmount && lnAddress?.isActive) {
        setPreferInvoice(false);
      }
    }, [preferInvoice, paramAmount, lnAddress]),
  );

  // Update amount, inputUnit, and inputCurrency when params change (e.g. returning from ReceiveAmountScreen)
  // amount is set unconditionally so that switching networks (which passes no amount) clears it
  useEffect(() => {
    logger.log(LOG_TAG, `Amount received from params: ${paramAmount} sats`);
    setAmount(paramAmount);
    if (paramInputUnit !== undefined) {
      logger.log(LOG_TAG, `Input unit received from params: ${paramInputUnit}`);
      setInputUnit(paramInputUnit);
    }
    if (paramInputCurrency !== undefined) {
      logger.log(LOG_TAG, `Input currency received from params: ${paramInputCurrency}`);
      setInputCurrency(paramInputCurrency);
    }
  }, [paramAmount, paramInputUnit, paramInputCurrency]);

  const isAltUsdt = asset.isAltUsdt();

  const isLightning = asset.isLightning();

  const crossChainSelection = useCrossChainProviderSelection({
    direction: 'receive',
    altAssetId: assetId,
    amount,
  });

  useEffect(() => {
    logger.log(LOG_TAG, `Mounted with assetId: ${assetId}`);

    if (isLightning) {
      logger.log(LOG_TAG, 'Lightning asset - using Lightning receive flow');
      setIsLoading(false);
      return;
    }

    if (isAltUsdt) {
      logger.log(LOG_TAG, 'Alt-USDt asset - skipping address generation');
      setIsLoading(false);
      return;
    }

    generateAddress();
  }, [assetId, isAltUsdt, isLightning]);

  const generateAddress = useCallback(async () => {
    logger.log(LOG_TAG, 'Generating new address...');
    setIsLoading(true);
    setAddressFailed(false);

    try {
      const result = await getReceiveAddress(assetId);
      if (result?.address) {
        logger.log(LOG_TAG, 'Address generated');
        setAddress(result.address);
      } else {
        logger.error(LOG_TAG, 'Failed to get address - no result');
        setAddressFailed(true);
      }
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to generate address:', error);
      setAddressFailed(true);
    } finally {
      setIsLoading(false);
    }
  }, [assetId, getReceiveAddress]);

  const handleBack = useCallback(() => {
    logger.debug(LOG_TAG, 'onPopInvoked - clearing amount');
    setAmount(undefined);
    navigation.goBack();
  }, [navigation]);

  const handleContactSupport = useCallback(() => {
    navigation.navigate(Routes.HELP_SUPPORT);
  }, [navigation]);

  const qrCardRef = useRef<ReceiveQRCardRef>(null);

  const paymentUri = useMemo(() => {
    if (!address) return '';
    return createReceiveUri(address, asset, amount);
  }, [address, asset, amount, createReceiveUri]);

  const handleCopyAddress = useCallback(() => {
    if (!address) return;
    logger.log(LOG_TAG, 'Address copied to clipboard');
    // The bare address only: the amount and asset ID travel in the QR.
    Clipboard.setString(address);
    showToast(t('addressCopied'));
  }, [address, showToast, t]);

  const autoCopiedRef = useRef(false);
  useEffect(() => {
    if (autoCopy && address && !autoCopiedRef.current) {
      autoCopiedRef.current = true;
      handleCopyAddress();
    }
  }, [autoCopy, address, handleCopyAddress]);

  const handleCaptureQR = useCallback(async () => {
    if (!qrCardRef.current) return null;
    return qrCardRef.current.capture();
  }, []);

  const handleSetAmount = useCallback(() => {
    logger.log(LOG_TAG, 'Navigating to Set Amount');
    navigation.navigate(Routes.RECEIVE_AMOUNT, { assetId });
  }, [assetId, navigation]);

  const handleGenerateNewAddress = useCallback(() => {
    logger.log(LOG_TAG, 'User requested new address generation');
    generateAddress();
  }, [generateAddress]);

  const handleSelectNetwork = useCallback(() => {
    navigation.navigate(Routes.RECEIVE_MENU, { filterAssetId: assetId, networkSelectorMode: true });
  }, [assetId, navigation]);

  const handleDirectPegIn = useCallback(() => {
    logger.log(LOG_TAG, 'Navigating to Direct Peg-In');
    navigation.navigate(Routes.DIRECT_PEG_IN);
  }, [navigation]);

  const showDirectPegIn = asset.isLBTC() && directPegInEnabled;

  const handleLightningSuccess = useCallback(
    (receivedAmount: number, txHash?: string) => {
      logger.log(LOG_TAG, 'Lightning payment received', { receivedAmount, txHash });
      // Reset under Home so this screen instance can't be revisited from the success screen.
      navigation.reset({
        index: 1,
        routes: [
          { name: Routes.HOME },
          {
            name: Routes.ASSET_SUCCESS,
            params: {
              isReceive: true,
              transactionId: txHash,
              assetId,
              amount: receivedAmount,
              inputUnit,
              inputCurrency,
            },
          },
        ],
      });
    },
    [navigation, assetId, inputUnit, inputCurrency],
  );

  // Lightning amount edit handler — disabled for now due to race conditions
  // with invoice generation and abandoned Lightning swap orders (see code review).
  // TODO: Enable when Lightning amount editing is supported

  const handleLightningCancel = useCallback(() => {
    logger.log(LOG_TAG, 'Lightning receive cancelled');
    navigation.goBack();
  }, [navigation]);

  if (isLightning) {
    const showLnAddress = lnAddress?.isActive === true && !preferInvoice;

    if (showLnAddress) {
      return (
        <SafeAreaView
          style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
          edges={['left', 'right', 'bottom']}
        >
          <AquaTopAppBar title={t('receiveLightningTitle')} onBackPressed={handleBack} />
          <View style={styles.body}>
            <ReceiveLightningAddressContent
              lnAddress={lnAddress!.address}
              onSwitchToInvoice={() => {
                setPreferInvoice(true);
                if (!amount) {
                  navigation.navigate(Routes.RECEIVE_AMOUNT, { assetId });
                }
              }}
            />
          </View>
        </SafeAreaView>
      );
    }

    if (amount) {
      return (
        <SafeAreaView
          style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
          edges={['left', 'right', 'bottom']}
        >
          <AquaTopAppBar title={t('receiveLightningTitle')} onBackPressed={handleBack} />
          <View style={[styles.body, styles.bodyFlushBottom]}>
            <ReceiveLightningContent
              amount={amount}
              autoCopy={autoCopy}
              onSuccess={handleLightningSuccess}
              onCancel={handleLightningCancel}
              onSwitchToAddress={
                lnAddress
                  ? lnAddress.isActive
                    ? () => setPreferInvoice(false)
                    : () => navigation.navigate(Routes.LN_ADDRESS_GIFT)
                  : undefined
              }
            />
          </View>
        </SafeAreaView>
      );
    }
  }

  // Receive uses the same unavailable state for unsupported routes and provider lookup failures,
  // parting only on the copy: an unreachable network is the user's to fix, not Support's.
  const crossChainOffline = crossChainSelection.status === 'offline';
  const crossChainBlocked =
    crossChainSelection.status === 'unavailable' ||
    crossChainSelection.status === 'error' ||
    crossChainOffline;

  // A failed "new address" keeps the previous one on screen. The flag survives a switch to a
  // network that loads no address, since the network picker reuses this screen.
  const showAddressError = !isAltUsdt && !isLightning && addressFailed && !address;

  if (isAltUsdt && crossChainBlocked) {
    return (
      <SafeAreaView
        style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
        edges={['left', 'right', 'bottom']}
      >
        <AquaTopAppBar title={asset.getDisplayName()} onBackPressed={handleBack} />
        <View style={[styles.body, styles.bodyFlushBottom]}>
          <View style={styles.unavailable}>
            <View style={styles.unavailableMessage}>
              <EmptyListState
                paddingTop={spacing.xl1}
                paragraphSubtitle
                icon={<AquaIcon.warning size={24} color={theme.colors.textInverse} />}
                iconVariant="warning"
                title={crossChainOffline ? t('connectionStatusOffline') : t('notAvailableRightNow')}
                subtitle={
                  crossChainOffline ? t('errorNoInternetConnection') : t('serviceCurrentlyDown')
                }
              />
            </View>
            <View style={styles.unavailableCtas}>
              <AquaButton.primary text={t('goBack')} onPress={handleBack} />
              {!crossChainOffline && (
                <AquaButton.secondary
                  text={t('commonContactSupport')}
                  onPress={handleContactSupport}
                />
              )}
            </View>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar title={asset.getDisplayName()} onBackPressed={handleBack} />

      {isAltUsdt && !crossChainHasError && (
        <View style={styles.subtitleContainer}>
          <AquaText.body2Medium
            text={t('assetsReceiveUsdtQRSubtitle')}
            style={{ color: theme.colors.textTertiary, textAlign: 'center' }}
          />
        </View>
      )}

      <View style={[styles.body, showAddressError && styles.bodyFlushBottom]}>
        {isAltUsdt ? (
          <ReceiveCrossChainContent
            asset={asset}
            amount={amount}
            onSelectNetwork={handleSelectNetwork}
            selection={crossChainSelection}
            onErrorStateChange={setCrossChainHasError}
          />
        ) : showAddressError ? (
          <ReceiveAddressErrorState
            onRetry={generateAddress}
            onCancel={() => navigation.popToTop()}
          />
        ) : (
          <>
            <ScrollView style={styles.scrollView} showsVerticalScrollIndicator={false}>
              <ReceiveQRCard
                ref={qrCardRef}
                address={address}
                asset={asset}
                amount={amount}
                onPress={handleCopyAddress}
                isLoading={isLoading}
              />
              <View style={styles.actionListContainer}>
                <ReceiveActionList
                  asset={asset}
                  amount={amount}
                  inputUnit={inputUnit}
                  inputCurrency={inputCurrency}
                  onSetAmount={handleSetAmount}
                  onGenerateNewAddress={handleGenerateNewAddress}
                  onSelectNetwork={handleSelectNetwork}
                  showDirectPegIn={showDirectPegIn}
                  onDirectPegIn={handleDirectPegIn}
                />
              </View>
            </ScrollView>

            <View style={styles.bottomNav}>
              <ReceiveBottomNav
                shareValue={paymentUri}
                onCopy={handleCopyAddress}
                onCaptureQR={handleCaptureQR}
              />
            </View>
          </>
        )}
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  subtitleContainer: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 4,
  },
  body: {
    flex: 1,
    paddingHorizontal: spacing.m1,
    paddingVertical: spacing.m1,
  },
  bodyFlushBottom: {
    paddingBottom: 0,
  },
  scrollView: {
    flex: 1,
  },
  actionListContainer: {
    marginTop: 24,
  },
  bottomNav: {
    paddingTop: 28,
    paddingBottom: 8,
  },
  unavailable: {
    flex: 1,
    justifyContent: 'space-between',
  },
  unavailableMessage: {
    flex: 1,
  },
  unavailableCtas: {
    paddingTop: spacing.m1,
    paddingBottom: 11,
    gap: spacing.m1,
  },
});
