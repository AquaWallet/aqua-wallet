import { useCallback } from 'react';
import Clipboard from '@react-native-clipboard/clipboard';
import { launchImageLibrary } from 'react-native-image-picker';
import { logger } from '../../utils/logger';
import { Asset } from '../wallet/types';
import {
  qrScannerService,
  QrScannerPopResult,
  QrScannerResultType,
  ImageScanResult,
} from './qrscanner';
import { decodeCompactSeedQr } from '../mnemonic/seedQr';
import { decodeQrImage } from './NativeQrImage';

const LOG_TAG = 'useQrScanner';

export const useQrScanner = () => {
  const parseQrAddressScan = useCallback(
    async (value: string, asset?: Asset): Promise<QrScannerPopResult> => {
      logger.log(LOG_TAG, 'parseQrAddressScan called');
      return qrScannerService.parseQrAddressScan(value, asset);
    },
    [],
  );

  const processClipboard = useCallback(async (asset?: Asset): Promise<QrScannerPopResult> => {
    logger.log(LOG_TAG, 'Processing clipboard');

    try {
      const clipboardContent = await Clipboard.getString();

      if (!clipboardContent || clipboardContent.trim().length === 0) {
        logger.warn(LOG_TAG, 'Clipboard is empty');
        return { type: QrScannerResultType.EMPTY };
      }

      const result = await qrScannerService.parseQrAddressScan(clipboardContent, asset);
      return result;
    } catch (error) {
      logger.error(LOG_TAG, 'Error processing clipboard', error);
      throw error;
    }
  }, []);

  const processImage = useCallback(async (): Promise<ImageScanResult> => {
    logger.log(LOG_TAG, 'Picking image from gallery');

    try {
      const result = await launchImageLibrary({
        mediaType: 'photo',
        selectionLimit: 1,
      });

      if (result.didCancel) {
        logger.log(LOG_TAG, 'Image picker cancelled');
        return { kind: 'cancelled' };
      }

      if (result.errorCode === 'permission') {
        logger.warn(LOG_TAG, 'Photo library permission denied');
        return { kind: 'permission-denied' };
      }

      if (result.errorCode) {
        logger.error(LOG_TAG, `Image picker error: ${result.errorMessage}`);
        return { kind: 'picker-error', message: result.errorMessage ?? 'Unknown error' };
      }

      const imageUri = result.assets?.[0]?.uri;
      if (!imageUri) {
        logger.warn(LOG_TAG, 'No image URI returned');
        return { kind: 'picker-error', message: 'No image URI returned' };
      }

      logger.log(LOG_TAG, 'Scanning image for QR codes');
      const qrValue = (await decodeQrImage(imageUri)) ?? '';

      if (!qrValue) {
        logger.warn(LOG_TAG, 'No QR code found in image');
        return { kind: 'no-qr' };
      }

      logger.log(LOG_TAG, 'QR code detected in image');
      return { kind: 'qr', value: qrValue };
    } catch (error) {
      logger.error(LOG_TAG, 'Error processing image', error);
      throw error;
    }
  }, []);

  /**
   * Parse a CompactSeedQR payload into BIP39 words.
   * @returns 12 BIP39 words on success, null on any format error
   */
  const parseQrSeedScan = useCallback((value: string): string[] | null => {
    return decodeCompactSeedQr(value);
  }, []);

  return {
    parseQrAddressScan,
    parseQrSeedScan,
    processClipboard,
    processImage,
  };
};
