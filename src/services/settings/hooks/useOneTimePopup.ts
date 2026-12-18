import { useState, useCallback } from 'react';
import { useAppSettings } from './useAppSettings';
import { AppSettings } from '../types';

type BooleanAppSettingKey = {
  [K in keyof AppSettings]: AppSettings[K] extends boolean ? K : never;
}[keyof AppSettings];

export interface UseOneTimePopupOptions {
  settingKey: BooleanAppSettingKey;
  /** Called when the user presses the secondary button; omitting it makes the returned onSecondaryAction a no-op. */
  onSecondaryAction?: () => void;
}

export interface UseOneTimePopupResult {
  /**
   * Call when the triggering action occurs.
   * Shows the popup if not yet dismissed, otherwise calls onProceed immediately.
   */
  check: (onProceed: () => void) => void;
  visible: boolean;
  onConfirm: () => void;
  onClose: () => void;
  onSecondaryAction: () => void;
}

const noop = () => {};

export function useOneTimePopup({
  settingKey,
  onSecondaryAction,
}: UseOneTimePopupOptions): UseOneTimePopupResult {
  const appSettings = useAppSettings();
  const displayed = appSettings[settingKey] as boolean;

  const [pending, setPending] = useState<(() => void) | null>(null);

  const check = useCallback(
    (onProceed: () => void) => {
      if (!displayed) {
        // Function-form of setState: prevents React from treating onProceed as an updater function
        setPending(() => onProceed);
      } else {
        onProceed();
      }
    },
    [displayed],
  );

  const onConfirm = useCallback(() => {
    if (!pending) return;
    appSettings.setValue(settingKey, 'true');
    pending();
    setPending(null);
  }, [pending, settingKey, appSettings]);

  const onClose = useCallback(() => {
    setPending(null);
  }, []);

  return {
    check,
    visible: pending !== null,
    onConfirm,
    onClose,
    onSecondaryAction: onSecondaryAction ?? noop,
  };
}
