import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  useCameraDevice,
  useCameraPermission,
  useCodeScanner,
  type CameraDevice,
  type CodeScanner,
} from 'react-native-vision-camera';
import { useLatestRef } from '../../hooks';
import { logger } from '../../utils/logger';
import { createScanGate } from './scanGate';

const LOG_TAG = 'useQrCamera';

export type QrCameraPermission = 'pending' | 'granted' | 'denied';
export type QrCameraTorch = 'off' | 'on';

export interface UseQrCameraOptions {
  /** Called once per admitted scan; call `releaseScan()` to let the next one through. */
  onCode: (value: string) => void;
  /** Combined with navigation focus. Pass false while an alert or a cover hides the camera. */
  enabled?: boolean;
  onPermissionDenied?: () => void;
}

export interface UseQrCameraResult {
  device: CameraDevice | undefined;
  permission: QrCameraPermission;
  isActive: boolean;
  torch: QrCameraTorch;
  toggleTorch: () => void;
  codeScanner: CodeScanner;
  releaseScan: () => void;
}

export function useQrCamera({
  onCode,
  enabled = true,
  onPermissionDenied,
}: UseQrCameraOptions): UseQrCameraResult {
  const device = useCameraDevice('back');
  const { hasPermission, requestPermission } = useCameraPermission();
  const [isRequestSettled, setIsRequestSettled] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [torch, setTorch] = useState<QrCameraTorch>('off');
  const [gate] = useState(createScanGate);
  const onPermissionDeniedRef = useLatestRef(onPermissionDenied);

  const isActive = isFocused && enabled;

  useEffect(() => {
    if (hasPermission) return;

    let isStale = false;
    const request = async () => {
      logger.log(LOG_TAG, 'Requesting camera permission');
      const granted = await requestPermission();
      logger.log(LOG_TAG, `Camera permission ${granted ? 'granted' : 'denied'}`);
      if (isStale) return;

      setIsRequestSettled(true);
      if (!granted) onPermissionDeniedRef.current?.();
    };
    void request();

    return () => {
      isStale = true;
    };
  }, [hasPermission, requestPermission, onPermissionDeniedRef]);

  useFocusEffect(
    useCallback(() => {
      logger.log(LOG_TAG, 'Screen focused, activating camera');
      gate.reset();
      setIsFocused(true);
      return () => {
        logger.log(LOG_TAG, 'Screen unfocused, deactivating camera');
        setIsFocused(false);
        setTorch('off');
      };
    }, [gate]),
  );

  const codeScanner = useCodeScanner({
    codeTypes: ['qr'],
    onCodeScanned: codes => {
      const value = codes[0]?.value;
      if (!value || !isActive) return;
      if (!gate.tryAcquire(value, Date.now())) return;
      onCode(value);
    },
  });

  const toggleTorch = useCallback(() => {
    const next = torch === 'off' ? 'on' : 'off';
    logger.log(LOG_TAG, `Flash toggled: ${next}`);
    setTorch(next);
  }, [torch]);

  const releaseScan = useCallback(() => {
    gate.release(Date.now());
  }, [gate]);

  const permission: QrCameraPermission = hasPermission
    ? 'granted'
    : isRequestSettled
    ? 'denied'
    : 'pending';

  return { device, permission, isActive, torch, toggleTorch, codeScanner, releaseScan };
}
