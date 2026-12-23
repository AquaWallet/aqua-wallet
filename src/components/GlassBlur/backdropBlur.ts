import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';
import DeviceInfo from 'react-native-device-info';

const ANDROID_12_API = 31;
const MIN_BLUR_TOTAL_MEMORY = 3 * 1024 ** 3;

let isSupported: boolean | undefined;

export const isAndroidBackdropBlurSupported = (): boolean => {
  if (isSupported === undefined) {
    isSupported =
      Platform.OS === 'android' &&
      Platform.Version >= ANDROID_12_API &&
      !DeviceInfo.isLowRamDevice() &&
      DeviceInfo.getTotalMemorySync() >= MIN_BLUR_TOTAL_MEMORY;
  }
  return isSupported;
};

const useIsReduceTransparencyEnabled = (): boolean => {
  const [isEnabled, setIsEnabled] = useState(false);
  useEffect(() => {
    let isActive = true;
    AccessibilityInfo.isReduceTransparencyEnabled().then(value => {
      if (isActive) setIsEnabled(value);
    });
    const subscription = AccessibilityInfo.addEventListener(
      'reduceTransparencyChanged',
      setIsEnabled,
    );
    return () => {
      isActive = false;
      subscription.remove();
    };
  }, []);
  return isEnabled;
};

export const useIsBackdropBlurSupported = (): boolean => {
  const isReduceTransparencyEnabled = useIsReduceTransparencyEnabled();
  return Platform.OS === 'ios' ? !isReduceTransparencyEnabled : isAndroidBackdropBlurSupported();
};
