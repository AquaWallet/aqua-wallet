import React, { useEffect, useRef } from 'react';

import { useAppSettings } from '../services';
import { applyLanguage } from './index';

/**
 * Drives i18next's active language from the persisted `languageCode` app setting.
 *
 * Renders nothing. Mount once near the app root. The `useRef` guard ensures
 * `changeLanguage` only fires when the language actually changes — not on every
 * settings emission (the underlying observable emits on any app-setting change).
 */
export const I18nSync: React.FC = () => {
  const { languageCode } = useAppSettings();
  const lastApplied = useRef<string | null>(null);

  useEffect(() => {
    if (!languageCode || lastApplied.current === languageCode) {
      return;
    }
    lastApplied.current = languageCode;
    void applyLanguage(languageCode);
  }, [languageCode]);

  return null;
};
