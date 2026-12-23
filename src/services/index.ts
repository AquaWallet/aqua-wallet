/** Barrel for src/services/ — the intended import surface for consumers outside this directory; add new public exports here. */

// HOOKS
export { useApp } from './useApp';
export type { UseAppResult } from './useApp';

// I18N
// Components keep importing hooks from '../../services'; the i18n instance lives in src/i18n.
export { useTranslation } from 'react-i18next';
export { default as i18n, t, applyLanguage, isRTLLanguageCode, deviceCountry } from '../i18n';
export { useIsRTL } from '../i18n/useIsRTL';

// SERVICES
export { appService } from './appService';
export { walletService } from './wallet/WalletService';
export type { InitializationStatus } from './appService';
export { NetworkReconnectPhase } from './appService';
export type { ConnectWithMnemonicOptions } from './appService';
export { WalletAlreadyExistsError } from './appService.errors';
export * from './connectivity';
export * from './errors';
export { connectivityService } from './connectivity/ConnectivityService';
export { deepLinkService } from './deepLink';
export { backupReminderService, useBackupReminder, getBackupReminderCountdown } from './backup';

export * from './wallet/types';
export * from './wallet/assetUtils';
export * from './wallet/menuAssetStructure';
export * from './wallet/regionAssets';
export * from './wallet/hooks';
export * from './price';
export * from './mnemonic/MnemonicService';
export * from './mnemonic/seedQr';
export * from './region';
export * from './marketplace';
export * from './giftCards';
export * from './address';
export * from './validation';
export * from './fee';
export * from './utils';
export * from './scanner';

// PIN AUTH
export * from './pin';
export * from './secureScreen';
export * from './migration';

// LIGHTNING (LNURL)
export * from './lightning';

// LIGHTNING ADDRESS (JAN3)
export * from './lightning-address';

// SWAP
export * from './swap';

// LWK (Liquid Wallet Kit)
export * from './lwk';

// STORAGE & DATABASE
export * from './storage';
export { databaseService } from './database';
export * from './settings';

// TRANSACTION METADATA
export * from './transactions';

// ACCOUNT (JAN3)
export * from './account';

// NATIVE BUYS
export * from './nativeBuys';
