import { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { walletSettingsService } from '../WalletSettingsService';
import { ThemeModeLabelKeys, ThemeSkinLabelKeys, type WalletSettings } from '../types';
import type { WalletSettingKey } from '../keys';
import { exchangeRateService } from '../../price/ExchangeRateService';
import type { CurrencyCode } from '../../utils/types';
import type { ExchangeRateSource } from '../../price/exchangeTypes';

/**
 * React hook for per-wallet settings.
 *
 * - `getCurrentSettings()` is synchronous and wallet-agnostic: it returns whichever wallet's
 *   settings `walletSettingsService.setCurrentWallet()` last loaded (called by `appService` on
 *   init and wallet switch), not scoped by this hook's `walletId` param.
 * - `walletId` only scopes writes (`setValue`, `deleteValue`, `setReferenceCurrency`).
 */
export function useWalletSettings(walletId: string) {
  const { t } = useTranslation();
  const [settings, setSettings] = useState<WalletSettings>(
    walletSettingsService.getCurrentSettings(),
  );

  useEffect(() => {
    const unsubscribe = walletSettingsService.subscribe(updatedSettings => {
      setSettings(updatedSettings);
    });

    return unsubscribe;
  }, []); // No deps - service handles wallet switching internally

  const modeLabel = t(ThemeModeLabelKeys[settings.themeMode]);
  const currentTheme =
    settings.themeSkin === 'default'
      ? modeLabel
      : `${modeLabel} · ${t(ThemeSkinLabelKeys[settings.themeSkin])}`;

  return {
    ...settings,
    currentTheme,

    setValue: useCallback(
      async (key: WalletSettingKey, value: string) => {
        await walletSettingsService.setValue(walletId, key, value);
      },
      [walletId],
    ),

    deleteValue: useCallback(
      async (key: WalletSettingKey) => {
        await walletSettingsService.deleteValue(walletId, key);
      },
      [walletId],
    ),

    setReferenceCurrency: useCallback(
      async (currency: string, source: string) => {
        await walletSettingsService.setReferenceCurrency(walletId, currency, source);
        exchangeRateService.applyPreferences({
          currency: currency as CurrencyCode,
          source: source as ExchangeRateSource,
        });
      },
      [walletId],
    ),

    // Drop every wallet's cached settings so the next read re-queries the DB.
    // Needed after a write that bypasses this service (e.g. a bulk database
    // import that can replace rows for any wallet).
    clearCache: useCallback(() => walletSettingsService.clearCache(), []),
  };
}
