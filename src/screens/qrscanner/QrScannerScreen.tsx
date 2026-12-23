import React, { useCallback, useEffect, useRef } from 'react';
import { View, StyleSheet, StatusBar, Alert, Linking, AppState } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Clipboard from '@react-native-clipboard/clipboard';
import { Camera } from 'react-native-vision-camera';
import { useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import { useAppNavigation, Routes } from '../../navigation';
import { AquaPrimitiveColors } from '../../theme/colors';
import { AquaButton, AquaIcon } from '../../components';
import { GlassButton, ScannerOverlay } from '../../components/QrScanner';
import { useQrCamera } from '../../components/QrScanner/useQrCamera';
import {
  useQrScanner,
  QrScannerResultType,
  QrScannerInvalidQrParametersException,
  useErrorMessage,
  Asset,
  AssetId,
  useSecureScreen,
  useTranslation,
} from '../../services';
import {
  ChipUnsupportedAddressError,
  isChipAddress,
  parseChipKey,
  normalizeChipScan,
} from '../../services/pokerchip';
import type { QrScannerPopResult } from '../../services/scanner/qrscanner/qr.types';
import { useScanResult, useSweepKey } from '../../contexts';
import { logger } from '../../utils/logger';
import type { RootStackParamList } from '../../navigation/types';
import type { LnurlWithdrawParams } from '../../services/address/types';

const LOG_TAG = 'QrScannerScreen';

export const QrScannerScreen: React.FC = () => {
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.QR_SCANNER>>();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const { formatError } = useErrorMessage();
  const { parseQrAddressScan, parseQrSeedScan, processImage } = useQrScanner();
  const { set: setScanResult } = useScanResult();
  const { put: putSweepKey } = useSweepKey();

  const insets = useSafeAreaInsets();
  const isAwaitingSettingsRef = useRef(false);
  // handleQrDetected is declared further down because it needs releaseScan from this hook;
  // the arrow defers the lookup until a code is actually scanned.
  const { device, permission, isActive, torch, toggleTorch, codeScanner, releaseScan } =
    useQrCamera({
      onCode: value => {
        void handleQrDetected(value);
      },
      onPermissionDenied: () =>
        Alert.alert(t('qrScannerCameraPermissionTitle'), t('qrScannerCameraPermissionMessage'), [
          { text: t('cancel'), onPress: () => navigation.goBack() },
          {
            text: t('openSettings'),
            onPress: () => {
              isAwaitingSettingsRef.current = true;
              void Linking.openSettings();
            },
          },
        ]),
    });

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active' || !isAwaitingSettingsRef.current) return;
      isAwaitingSettingsRef.current = false;
      if (Camera.getCameraPermissionStatus() !== 'granted') {
        logger.log(LOG_TAG, 'Back from Settings without camera permission, closing scanner');
        navigation.goBack();
      }
    });
    return () => subscription.remove();
  }, [navigation]);

  const { assetId, source, chipAddress } = route.params ?? {};
  const isScanningKey = source === 'chipKey';
  const asset = assetId ? Asset.fromId(assetId) : undefined;

  // The viewfinder shows the key's QR. Every other scan keeps screenshots.
  useSecureScreen(isScanningKey);

  /**
   * Navigate with scanned result
   *
   * Two scenarios based on `source` param:
   * 1. source='send': Store result in context and goBack() to SendAssetScreen
   *    - SendAssetScreen reads from context on focus
   *    - Clean stack: SendMenu → SendAsset (scanner removed)
   *
   * 2. source='home' or undefined: Replace scanner with new SendAssetScreen
   *    - Clean stack: Home → SendAsset (scanner replaced)
   */
  const navigateWithResult = useCallback(
    (rawInput: string, detectedAssetId: AssetId) => {
      const targetAssetId = assetId || detectedAssetId;

      logger.log(LOG_TAG, `Navigating: source=${source}, asset=${targetAssetId}`);

      if (source === 'send') {
        setScanResult({ kind: 'address', address: rawInput, assetId: targetAssetId });
        navigation.goBack();
      } else {
        navigation.replace(Routes.SEND_ASSET, {
          assetId: targetAssetId,
          address: rawInput,
          assetAutoDetected: !assetId,
        });
      }
    },
    [source, assetId, navigation, setScanResult],
  );

  const alertAndResume = useCallback(
    (title: string, message: string) =>
      Alert.alert(title, message, [{ text: t('ok'), onPress: releaseScan }]),
    [t, releaseScan],
  );

  const alertScanError = useCallback(
    (error: unknown, failedMessage: string, onDismiss?: () => void) => {
      const buttons = [{ text: t('ok'), onPress: onDismiss }];
      if (error instanceof QrScannerInvalidQrParametersException) {
        const message = formatError(error);
        logger.warn(LOG_TAG, `QR validation failed: ${message}`);
        Alert.alert(t('scanQrCodeValidationAlertTitle'), message, buttons);
      } else {
        logger.error(LOG_TAG, 'QR processing error', error);
        Alert.alert(t('error'), failedMessage, buttons);
      }
    },
    [formatError, t],
  );

  const navigateToLnurlWithdraw = useCallback(
    (withdrawParams: LnurlWithdrawParams) => {
      logger.log(LOG_TAG, 'Navigating to LNURL-withdraw');
      navigation.replace(Routes.LNURL_WITHDRAW, { withdrawParams });
    },
    [navigation],
  );

  // Returns true when it navigated away. On false the camera path re-arms scanning and
  // paste/gallery tell the user nothing usable was found.
  const dispatchScanResult = useCallback(
    (value: string, result: QrScannerPopResult): boolean => {
      switch (result.type) {
        case QrScannerResultType.SEND:
          if (!result.parsedAddress.assetId) {
            logger.warn(LOG_TAG, 'No assetId in parsed result');
            return false;
          }
          navigateWithResult(value, result.parsedAddress.assetId);
          return true;
        case QrScannerResultType.LNURL_WITHDRAW:
          navigateToLnurlWithdraw(result.withdrawParams);
          return true;
        case QrScannerResultType.SAM_ROCK:
          logger.log(LOG_TAG, 'Navigating to SamRock setup');
          navigation.replace(Routes.SAM_ROCK, { request: result.request });
          return true;
        default:
          return false;
      }
    },
    [navigateWithResult, navigateToLnurlWithdraw, navigation],
  );

  // Returns true when source='restore' (caller should not fall through to address parsing).
  const tryConsumeSeedQr = useCallback(
    (rawValue: string): boolean => {
      if (source !== 'restore') return false;

      const words = parseQrSeedScan(rawValue);
      if (words) {
        logger.log(LOG_TAG, `Seed QR decoded: ${words.length} words`);
        setScanResult({ kind: 'seed', words });
        navigation.goBack();
      } else {
        logger.warn(LOG_TAG, 'Invalid seed QR');
        alertAndResume(t('scanQrCodeValidationAlertTitle'), t('qrScannerInvalidSeedQrMessage'));
      }
      return true;
    },
    [source, parseQrSeedScan, setScanResult, navigation, alertAndResume, t],
  );

  // Returns true when source='chip' (caller should not fall through to address parsing).
  const tryConsumeChipQr = useCallback(
    (rawValue: string): boolean => {
      if (source !== 'chip') return false;

      // Reject a non-chip code here rather than on the balance screen: this screen is
      // replaced on navigate, so an error there has no way back to the camera.
      if (!isChipAddress(rawValue)) {
        logger.warn(LOG_TAG, 'Scanned code is not a chip address');
        alertAndResume(
          t('scanQrCodeValidationAlertTitle'),
          formatError(new ChipUnsupportedAddressError()),
        );
        return true;
      }

      navigation.replace(Routes.POKERCHIP_BALANCE, {
        address: normalizeChipScan(rawValue),
      });
      return true;
    },
    [source, navigation, t, alertAndResume, formatError],
  );

  // Returns true when source='chipKey'. The scanned value is a private key: it is handed
  // to the sweep through an in-memory context, never through a route param or a log.
  const tryConsumeChipKeyQr = useCallback(
    (rawValue: string): boolean => {
      if (source !== 'chipKey') return false;

      if (!chipAddress) {
        logger.error(LOG_TAG, 'Chip key scan opened without the chip address to check against');
        navigation.goBack();
        return true;
      }

      try {
        putSweepKey(parseChipKey(rawValue, chipAddress));
      } catch (error) {
        logger.warn(LOG_TAG, 'Scanned key was refused');
        alertAndResume(t('scanQrCodeValidationAlertTitle'), formatError(error));
        return true;
      }

      navigation.goBack();
      return true;
    },
    [source, chipAddress, putSweepKey, navigation, t, alertAndResume, formatError],
  );

  const consumeBySource = useCallback(
    (rawValue: string): boolean =>
      tryConsumeSeedQr(rawValue) || tryConsumeChipQr(rawValue) || tryConsumeChipKeyQr(rawValue),
    [tryConsumeSeedQr, tryConsumeChipQr, tryConsumeChipKeyQr],
  );

  const emptyClipboardMessage =
    source === 'restore' ? t('qrScannerNoSeedInClipboard') : t('qrScannerNoAddressInClipboard');

  const handleQrDetected = useCallback(
    async (rawValue: string) => {
      // A scan can carry a seed or a BTCPay setup link with a live code: never log any prefix.
      logger.log(LOG_TAG, `QR detected (source=${source ?? 'none'}, ${rawValue.length} chars)`);

      if (consumeBySource(rawValue)) return;

      try {
        const result = await parseQrAddressScan(rawValue, asset);
        if (!dispatchScanResult(rawValue, result)) {
          logger.warn(LOG_TAG, `Scan produced no destination: ${result.type}`);
          releaseScan();
        }
      } catch (error) {
        alertScanError(error, t('qrScannerProcessFailed'), releaseScan);
      }
    },
    [
      parseQrAddressScan,
      asset,
      consumeBySource,
      dispatchScanResult,
      source,
      releaseScan,
      alertScanError,
      t,
    ],
  );

  const handleClose = () => {
    logger.log(LOG_TAG, 'Close pressed');
    navigation.goBack();
  };

  const handlePaste = useCallback(async () => {
    logger.log(LOG_TAG, 'Paste pressed');
    try {
      const clipboardText = await Clipboard.getString();
      const trimmed = clipboardText?.trim();
      if (!trimmed) {
        Alert.alert(t('qrScannerEmptyClipboardTitle'), emptyClipboardMessage);
        return;
      }

      if (consumeBySource(trimmed)) return;

      const result = await parseQrAddressScan(trimmed, asset);
      if (!dispatchScanResult(trimmed, result)) {
        Alert.alert(t('qrScannerEmptyClipboardTitle'), emptyClipboardMessage);
      }
    } catch (error) {
      alertScanError(error, t('qrScannerProcessClipboardFailed'));
    }
  }, [
    parseQrAddressScan,
    asset,
    consumeBySource,
    dispatchScanResult,
    emptyClipboardMessage,
    alertScanError,
    t,
  ]);

  const handleGallery = useCallback(async () => {
    logger.log(LOG_TAG, 'Gallery pressed');
    try {
      const imageScan = await processImage();

      switch (imageScan.kind) {
        case 'cancelled':
          return;
        case 'permission-denied':
          Alert.alert(t('qrScannerPhotoPermissionTitle'), t('qrScannerPhotoPermissionMessage'), [
            { text: t('cancel'), style: 'cancel' },
            { text: t('openSettings'), onPress: () => Linking.openSettings() },
          ]);
          return;
        case 'picker-error':
          Alert.alert(t('error'), t('qrScannerGalleryOpenFailed'));
          return;
        case 'no-qr':
          Alert.alert(
            t('qrScannerNoQrFoundTitle'),
            source === 'restore' ? t('qrScannerNoSeedInImage') : t('qrScannerNoQrInImage'),
          );
          return;
        case 'qr': {
          if (consumeBySource(imageScan.value)) return;

          const parsed = await parseQrAddressScan(imageScan.value, asset);
          if (!dispatchScanResult(imageScan.value, parsed)) {
            Alert.alert(t('qrScannerNoQrFoundTitle'), t('qrScannerNoQrInImage'));
          }
          return;
        }
      }
    } catch (error) {
      alertScanError(error, t('qrScannerProcessImageFailed'));
    }
  }, [
    processImage,
    asset,
    source,
    consumeBySource,
    parseQrAddressScan,
    dispatchScanResult,
    alertScanError,
    t,
  ]);

  if (permission !== 'granted') {
    return (
      <View style={[styles.container, { backgroundColor: AquaPrimitiveColors.black }]}>
        <StatusBar barStyle="light-content" />
      </View>
    );
  }

  if (!device) {
    logger.error(LOG_TAG, 'No camera device available');
    return (
      <View style={[styles.container, { backgroundColor: AquaPrimitiveColors.black }]}>
        <StatusBar barStyle="light-content" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />

      <Camera
        style={StyleSheet.absoluteFill}
        device={device}
        isActive={isActive}
        codeScanner={codeScanner}
        torch={torch}
      />

      <ScannerOverlay />

      <GlassButton
        style={{ position: 'absolute', top: insets.top + 16, right: insets.right + 32 }}
        icon={<AquaIcon.close size={24} color={AquaPrimitiveColors.white} />}
        onPress={handleClose}
      />

      <View
        style={{
          position: 'absolute',
          bottom: insets.bottom + 16,
          left: insets.left + 32,
          right: insets.right + 32,
          gap: 16,
        }}
      >
        {isScanningKey && chipAddress ? (
          <AquaButton.tertiary
            text={t('bitcoinChipEnterKeyManually')}
            textColor={AquaPrimitiveColors.white}
            onPress={() => navigation.navigate(Routes.POKERCHIP_KEY_ENTRY, { chipAddress })}
          />
        ) : null}

        <View style={styles.buttonBar}>
          {/* A private key must not travel through the OS clipboard or a photo, both of
              which outlive the scan and are readable by other apps. It is scanned or typed. */}
          {!isScanningKey && (
            <>
              <GlassButton
                icon={<AquaIcon.paste size={24} color={AquaPrimitiveColors.white} />}
                onPress={handlePaste}
              />

              <View style={styles.buttonSpacer} />

              <GlassButton
                icon={<AquaIcon.gallery size={24} color={AquaPrimitiveColors.white} />}
                onPress={handleGallery}
              />
            </>
          )}

          <GlassButton
            style={styles.flashButton}
            icon={
              torch === 'on' ? (
                <AquaIcon.flashOff size={24} color={AquaPrimitiveColors.white} />
              ) : (
                <AquaIcon.flash size={24} color={AquaPrimitiveColors.white} />
              )
            }
            onPress={toggleTorch}
          />
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: AquaPrimitiveColors.black,
  },
  buttonBar: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  buttonSpacer: {
    flex: 1,
  },
  flashButton: {
    marginLeft: 16,
  },
});
