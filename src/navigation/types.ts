import type {
  NativeStackNavigationOptions,
  NativeStackScreenProps,
} from '@react-navigation/native-stack';
import type { AssetId, Asset, GiftCardProviderId, GiftCardsTab } from '../services';
import type { LnurlWithdrawParams } from '../services/address/types';
import type { SamRockRequest } from '../services/samrock/samRockLink';
import type { Transaction, FiatRateSnapshot } from '../services/transactions/types';
import type { AppSheet } from '../contexts';
import type { ChipBalance } from '../services/pokerchip';
import type { DisplayUnit } from '../services/utils/units';
import type { CurrencyCode } from '../services/utils/types';
import type { RampOrder, RampOrderListItem, RampProvider } from '../services/nativeBuys/types';
import type { ServiceType } from '../services/swap/types';
import type { SwapProviderRow } from '../components/swap';
import type { EulenDepositStatus } from '../services/depix/types';

export type { NativeStackNavigationOptions };

/**
 * Shared params for any screen that acts as a prerequisite gate.
 *
 * When a caller wants the gate to forward to a destination after completion,
 * it passes `returnTo` (route name) and optionally `returnParams`. The gate
 * screen calls `useReturnTo().completeAndReturn()` on success — which navigates
 * to `returnTo` if set, otherwise falls back to `goBack()`.
 *
 * Example:
 *   navigation.navigate(Routes.REGION_SETTINGS, {
 *     returnTo: Routes.HOME,
 *     returnParams: { openTab: HomeTab.MARKETPLACE },
 *   });
 */
export type ReturnToParams = {
  returnTo?: keyof RootStackParamList;
  returnParams?: Record<string, unknown>;
};

/**
 * Plugin route parameter types.
 * One entry per plugin that has a screen. Route keys follow the pattern
 * '/plugin/{pluginId}Screen'. This block is the full list of plugin routes.
 */
export type PluginRouteParams = {
  '/plugin/devtoolsScreen': undefined;
  '/plugin/sms4satsScreen': undefined;
};

export enum HomeTab {
  WALLET = 0,
  SWAP = 2,
  MARKETPLACE = 3,
  SETTINGS = 4,
}

interface TxSuccessBaseParams {
  assetId: AssetId;
  amount: number;
  inputUnit?: DisplayUnit;
  inputCurrency?: CurrencyCode;
}

export interface SendSuccessParams extends TxSuccessBaseParams {
  isReceive?: false;
  transactionId: string;
  recipientAddress: string;
  sentAmount?: number; // cross-chain deposit; `amount` stays what the recipient gets
  feeAmount?: number; // raw fee amount, in the fee asset's smallest unit
  isTaxiFee?: boolean;
  feeFormatted?: string; // Includes ticker, e.g. "0.00001234 BTC"
  feeAmountFiat?: string; // e.g., "$0.56"
  fiatRateSnapshot?: FiatRateSnapshot;
  swapOrderId?: string;

  lnurlSource?: string;
  receiptUrl?: string;
  /** LUD-09 successAction `description`. */
  receiptLabel?: string;
  /** A gift card bought with this payment: the screen offers only its Card Details. */
  giftCardOrder?: { provider: GiftCardProviderId; orderId: string };
}

export interface ReceiveSuccessParams extends TxSuccessBaseParams {
  isReceive: true;
  /** Absent when the swap completed without reporting its claim tx; View Receipt is then hidden. */
  transactionId?: string;
}

export type RootStackParamList = {
  // Root & Core
  '/loggerTable': undefined;
  '/envSwitchScreen': undefined;
  '/storedWallets': undefined;
  '/editWalletScreen': {
    walletId: string;
    isPostRestore?: boolean;
    isPostCreate?: boolean;
    prefillName?: string;
  };
  '/webviewScreen': { url: string; title?: string };
  '/btcMapScreen': undefined;
  '/onRampScreen': undefined;

  // Onboarding & Auth
  '/splash': { deleteWalletId?: string } | undefined;
  '/backupInvite': { walletId: string };
  '/walletBackupConfirmation': { walletId?: string } | undefined;
  '/wallet-restore': ReturnToParams | undefined;
  '/walletRecoveryPhraseScreen': { isOnboarding: boolean; walletId?: string };
  '/setupWarningPin': undefined;
  '/setupPin': undefined;
  '/checkPin': {
    mode?: 'verify' | 'remove';
    // NOTE: Function params are a React Navigation anti-pattern (not serializable for
    // deep linking). Pragmatic choice here — PIN screens are never deep-linked, and
    // passing a callback avoids coupling CheckPinScreen to every caller's navigation logic.
    onSuccess?: () => void;
    canCancel?: boolean;
    // Disables the navigator animation, e.g. for a caller that animates the hand-off itself.
    noTransition?: boolean;
    // For a caller whose logo already sits where this page draws its own.
    fadeInContent?: boolean;
    // Offers the biometric key on an undismissable entry; a biometric success runs onSuccess.
    allowBiometricUnlock?: boolean;
    onCancel?: () => void;
  };
  '/walletPhraseWarningScreen': { isOnboarding: boolean; walletId?: string };
  '/walletRecoveryQRScreen': { walletId: string };
  // 'unlockPin' checks the phrase against the stored wallets to clear an unreadable PIN, and
  // restores nothing.
  '/walletRestoreInput': (ReturnToParams & { mode?: 'restore' | 'unlockPin' }) | undefined;
  '/wallet-restore-review': { words: string[] } & ReturnToParams;
  '/walletRestoredSuccessfullyScreen': undefined;
  '/walletCreatedSuccessfullyScreen': undefined;
  '/selectRegionOnboarding': {
    pendingSheet: Extract<AppSheet, { type: 'walletCreated' | 'walletRestored' }>;
  };

  // Main App
  // Preselect Swap assets and amount; consumed once by SwapTab.
  '/home':
    | {
        openTab?: HomeTab;
        swapDeliverAssetId?: AssetId;
        swapReceiveAssetId?: AssetId;
        swapAmount?: number;
      }
    | undefined;

  // Wallet & Assets
  '/assetTransactionsScreen': { assetId: AssetId; openLnAddressSetup?: boolean };
  '/assetTransactionDetailsScreen': {
    transaction: Transaction;
    /** True only for SendSuccessContent's "View Receipt" — see mergeLiveTransaction. */
    isReceipt?: boolean;
  };
  '/manageAssetsScreen': undefined;
  '/addAssetsScreen': undefined;
  '/displayUnitSettingsScreen': undefined;

  // Send
  '/sendMenu': undefined;
  '/sendAssetScreen': {
    assetId: AssetId;
    address?: string;
    assetAutoDetected?: boolean;
  };
  '/sendAssetTransactionCompleteScreen': { transactionId: string; assetId: AssetId };
  '/assetSuccess': SendSuccessParams | ReceiveSuccessParams;
  '/customFeeInput': {
    minFeeRate: number; // Sat/vB
    transactionVsize: number;
    onSelectFee: (feeRate: number) => void;
    inputCurrency?: CurrencyCode;
  };
  '/addNote': {
    initialNote?: string;
    onSave: (note: string) => void;
  };

  // Receive
  '/receiveMenu': { filterAssetId?: AssetId; networkSelectorMode?: boolean } | undefined;
  '/receiveAssetScreen': {
    assetId: AssetId;
    amount?: number;
    inputUnit?: DisplayUnit;
    inputCurrency?: CurrencyCode;
    autoCopy?: boolean;
  };
  '/receiveAmountScreen': {
    assetId: AssetId;
    initialAmount?: number;
    /** For Lightning/swaps: minimum amount in satoshis */
    minAmount?: number;
    /** For Lightning/swaps: maximum amount in satoshis */
    maxAmount?: number;
    /** For Lightning/swaps: network fee in satoshis */
    networkFeeAmount?: number;
    /** When true, the amount is mandatory and saving replaces this screen with the receive screen. */
    isAmountCompulsory?: boolean;
    autoCopy?: boolean;
  };
  '/receiveProviderScreen': {
    rows: SwapProviderRow[];
    onSelect: (serviceType: ServiceType) => void;
  };
  '/directPegInScreen': undefined;

  // Swap (Sideswap) — SwapTab is inline in HomeScreen, not a stack screen.
  '/swapReviewScreen': {
    selectedUnit?: DisplayUnit;
    selectedCurrency?: CurrencyCode;
  };
  '/swapOrdersScreen': undefined;
  '/swapOrderDetailScreen': { orderId: string };

  // Boltz (Lightning Network)
  '/boltzSwapsScreen': undefined;
  '/boltzSwapDetailScreen': { swapId: string };
  '/lnurlWithdrawScreen': { withdrawParams: LnurlWithdrawParams };

  // QR & Scanning
  '/qrScannerScreen': {
    /** Asset to validate scanned address against */
    assetId?: AssetId;
    /** Determines navigation behavior after a successful scan */
    source?: 'home' | 'send' | 'restore' | 'chip' | 'chipKey';
    /**
     * source='chipKey' only: the address printed on the chip, which the scanned key must
     * be proven to control. Public — it is printed on the outside of the chip.
     */
    chipAddress?: string;
  };
  '/textScannerScreen': { mode?: 'send' | 'receive' };
  '/scanScreen': { mode?: 'send' | 'receive' | 'general' };
  '/addressSelectionScreen': { addresses: string[] };

  // Settings
  '/languageSettingsScreen': undefined;
  '/regionSettingsScreen': ReturnToParams | undefined;
  '/notesSettingsScreen': undefined;
  '/exchangeRateSettingsScreen': undefined;
  '/priceSourceScreen': { currencyCode: string; sources: string[] };
  '/conversionCurrenciesSettingsScreen': undefined;
  '/settings/themes': undefined;
  '/settings/auto-lock': undefined;
  '/blockExplorerSettingsScreen': undefined;
  '/electrumServerSettingsScreen': undefined;
  '/settings/security': undefined;
  '/settings/advanced': undefined;
  '/settings/wallet': { walletId?: string } | undefined;
  '/helpSupportScreen': undefined;
  '/accountSettings': undefined;
  '/lnAddressEditScreen': { username: string };
  '/lnAddressGiftScreen': { debug?: boolean; canDismiss?: boolean } | undefined;
  '/experimentalFeaturesScreen': undefined;
  '/btcpayServerScreen': undefined;

  // Wallet Management
  '/addressList': { assetId: AssetId };
  '/watchOnlyListScreen': undefined;
  '/unitCurrencySelectionScreen': {
    asset: Asset;
    currentUnit?: DisplayUnit;
    currentCurrency?: CurrencyCode;
    onSelect?: (unit: DisplayUnit, currency: CurrencyCode) => void;
  };

  // Lending (Loan features)
  '/loansListingsScreen': undefined;
  '/createContractScreen': undefined;
  '/contractDetailsScreen': undefined;
  '/repayContractScreen': undefined;
  '/withdrawCollateralScreen': undefined;

  // Internal Transactions
  '/internalSendAmountScreen': { assetId: string };
  '/internalSendReviewScreen': { assetId: string; amount: number };
  '/internalSendCompleteScreen': { transactionId: string };

  // Replace By Fee (RBF)
  '/rbfFeeInput': { transactionId: string };

  // Pokerchip (NFC feature)
  '/pokerchipScreen': undefined;
  '/pokerchipBalanceScreen': { address: string };
  '/pokerchipKeyEntryScreen': {
    /**
     * The address printed on the chip, which the typed key must be proven to control. Public;
     * the key itself goes back through SweepKeyContext, never through params.
     */
    chipAddress: string;
  };
  '/pokerchipSweepScreen': { chip: ChipBalance };

  // Private Integrations (Jan3 / Debit Card)
  '/login': ReturnToParams;
  '/otp': { email: string } & ReturnToParams;
  '/debitCardOnboarding': undefined;
  '/debitCardMyCard': undefined;
  '/debitCardTopUp': undefined;
  '/debitCardStyleSelection': undefined;

  // Native Buys (fiat → BTC on-ramp)
  '/nativeBuys': { preselectProvider?: RampProvider } | undefined;
  '/nativeBuysOrderSuccess': { order: RampOrder };
  '/nativeBuysOrders': undefined;
  '/nativeBuysOrderDetail': { order: RampOrderListItem };

  // Depix (PIX on-ramp)
  '/depixScreen': undefined;
  '/depixAmountEntryScreen': undefined;
  '/depixKycScreen': undefined;
  '/depixQrScreen': {
    depositId: number;
    qrCopyPaste?: string;
    amountBrlCents?: number;
    netAmountBrlCents?: number;
    feeBrlCents?: number;
    status?: EulenDepositStatus;
  };

  // Gift Cards (Marketplace)
  '/giftCardsUseBitcoinScreen': undefined;
  '/giftCardsScreen': { provider: GiftCardProviderId; initialTab?: GiftCardsTab };
  '/giftCardsPurchaseScreen': { provider: GiftCardProviderId; cardId: string };
  '/giftCardsOrderDetailsScreen': { provider: GiftCardProviderId; orderId: string };

  // Other
  '/samRockScreen': { request: SamRockRequest };
  '/debugDatabaseScreen': undefined;
  '/migrationDiagnosticsScreen': undefined;
  '/subaccountsDebugScreen': undefined;

  // Debug/Dev Screens (not in Flutter, only for React Native development)
  '/testingScreen': undefined;
  '/liquidTestChipScreen': undefined;
} & PluginRouteParams;

export type RootStackScreenProps<T extends keyof RootStackParamList> = NativeStackScreenProps<
  RootStackParamList,
  T
>;

export const Routes = {
  // Root & Core
  LOGGER: '/loggerTable' as const,
  ENV_SWITCH: '/envSwitchScreen' as const,
  STORED_WALLETS: '/storedWallets' as const,
  EDIT_WALLET: '/editWalletScreen' as const,
  WEBVIEW: '/webviewScreen' as const,
  BTC_MAP: '/btcMapScreen' as const,
  ON_RAMP: '/onRampScreen' as const,

  // Onboarding & Auth
  SPLASH: '/splash' as const,
  WALLET_BACKUP: '/backupInvite' as const,
  WALLET_BACKUP_CONFIRMATION: '/walletBackupConfirmation' as const,
  WALLET_RESTORE: '/wallet-restore' as const,
  WALLET_RECOVERY_PHRASE: '/walletRecoveryPhraseScreen' as const,
  PIN_WARNING: '/setupWarningPin' as const,
  SETUP_PIN: '/setupPin' as const,
  CHECK_PIN: '/checkPin' as const,
  WALLET_PHRASE_WARNING: '/walletPhraseWarningScreen' as const,
  WALLET_RECOVERY_QR: '/walletRecoveryQRScreen' as const,
  WALLET_RESTORE_INPUT: '/walletRestoreInput' as const,
  WALLET_RESTORE_REVIEW: '/wallet-restore-review' as const,
  WALLET_RESTORED_SUCCESSFULLY: '/walletRestoredSuccessfullyScreen' as const,
  WALLET_CREATED_SUCCESSFULLY: '/walletCreatedSuccessfullyScreen' as const,
  SELECT_REGION_ONBOARDING: '/selectRegionOnboarding' as const,

  // Main App
  HOME: '/home' as const,

  // Wallet & Assets
  ASSET_TRANSACTIONS: '/assetTransactionsScreen' as const,
  ASSET_TRANSACTION_DETAILS: '/assetTransactionDetailsScreen' as const,
  MANAGE_ASSETS: '/manageAssetsScreen' as const,
  ADD_ASSETS: '/addAssetsScreen' as const,
  DISPLAY_UNITS: '/displayUnitSettingsScreen' as const,

  // Send
  SEND_MENU: '/sendMenu' as const,
  SEND_ASSET: '/sendAssetScreen' as const,
  SEND_ASSET_COMPLETE: '/sendAssetTransactionCompleteScreen' as const,
  ASSET_SUCCESS: '/assetSuccess' as const,
  CUSTOM_FEE: '/customFeeInput' as const,
  ADD_NOTE: '/addNote' as const,

  // Receive
  RECEIVE_MENU: '/receiveMenu' as const,
  RECEIVE_ASSET: '/receiveAssetScreen' as const,
  RECEIVE_AMOUNT: '/receiveAmountScreen' as const,
  RECEIVE_PROVIDER: '/receiveProviderScreen' as const,
  DIRECT_PEG_IN: '/directPegInScreen' as const,

  // Swap — SwapTab is inline in HomeScreen
  SWAP_REVIEW: '/swapReviewScreen' as const,
  SWAP_ORDERS: '/swapOrdersScreen' as const,
  SWAP_ORDER_DETAIL: '/swapOrderDetailScreen' as const,

  // Boltz
  BOLTZ_SWAPS: '/boltzSwapsScreen' as const,
  BOLTZ_SWAP_DETAIL: '/boltzSwapDetailScreen' as const,
  LNURL_WITHDRAW: '/lnurlWithdrawScreen' as const,

  // QR & Scanning
  QR_SCANNER: '/qrScannerScreen' as const,
  TEXT_SCANNER: '/textScannerScreen' as const,
  SCAN: '/scanScreen' as const,
  ADDRESS_SELECTION: '/addressSelectionScreen' as const,

  // Settings
  LANGUAGE_SETTINGS: '/languageSettingsScreen' as const,
  REGION_SETTINGS: '/regionSettingsScreen' as const,
  NOTES_SETTINGS: '/notesSettingsScreen' as const,
  EXCHANGE_RATE_SETTINGS: '/exchangeRateSettingsScreen' as const,
  PRICE_SOURCE: '/priceSourceScreen' as const,
  CONVERSION_CURRENCIES: '/conversionCurrenciesSettingsScreen' as const,
  THEMES_SETTINGS: '/settings/themes' as const,
  AUTO_LOCK_SETTINGS: '/settings/auto-lock' as const,
  BLOCK_EXPLORER_SETTINGS: '/blockExplorerSettingsScreen' as const,
  ELECTRUM_SERVER_SETTINGS: '/electrumServerSettingsScreen' as const,
  SECURITY_SETTINGS: '/settings/security' as const,
  ADVANCED_SETTINGS: '/settings/advanced' as const,
  WALLET_SETTINGS: '/settings/wallet' as const,
  HELP_SUPPORT: '/helpSupportScreen' as const,
  ACCOUNT_SETTINGS: '/accountSettings' as const,
  LN_ADDRESS_EDIT: '/lnAddressEditScreen' as const,
  LN_ADDRESS_GIFT: '/lnAddressGiftScreen' as const,
  EXPERIMENTAL_FEATURES: '/experimentalFeaturesScreen' as const,
  BTCPAY_SERVER: '/btcpayServerScreen' as const,

  // Wallet Management
  ADDRESS_LIST: '/addressList' as const,
  WATCH_ONLY_LIST: '/watchOnlyListScreen' as const,
  UNIT_CURRENCY_SELECTION: '/unitCurrencySelectionScreen' as const,

  // Lending
  LOANS_LISTINGS: '/loansListingsScreen' as const,
  CREATE_CONTRACT: '/createContractScreen' as const,
  CONTRACT_DETAILS: '/contractDetailsScreen' as const,
  REPAY_CONTRACT: '/repayContractScreen' as const,
  WITHDRAW_COLLATERAL: '/withdrawCollateralScreen' as const,

  // Internal Transactions
  INTERNAL_SEND_AMOUNT: '/internalSendAmountScreen' as const,
  INTERNAL_SEND_REVIEW: '/internalSendReviewScreen' as const,
  INTERNAL_SEND_COMPLETE: '/internalSendCompleteScreen' as const,

  // RBF
  RBF_FEE_INPUT: '/rbfFeeInput' as const,

  // Pokerchip
  POKERCHIP: '/pokerchipScreen' as const,
  POKERCHIP_BALANCE: '/pokerchipBalanceScreen' as const,
  POKERCHIP_KEY_ENTRY: '/pokerchipKeyEntryScreen' as const,
  POKERCHIP_SWEEP: '/pokerchipSweepScreen' as const,

  // Private Integrations
  JAN3_LOGIN: '/login' as const,
  JAN3_OTP: '/otp' as const,
  DEBIT_CARD_ONBOARDING: '/debitCardOnboarding' as const,
  DEBIT_CARD_MY_CARD: '/debitCardMyCard' as const,
  DEBIT_CARD_TOP_UP: '/debitCardTopUp' as const,
  DEBIT_CARD_STYLE_SELECTION: '/debitCardStyleSelection' as const,

  // Native Buys (fiat → BTC on-ramp)
  NATIVE_BUYS: '/nativeBuys' as const,
  NATIVE_BUYS_ORDER_SUCCESS: '/nativeBuysOrderSuccess' as const,
  NATIVE_BUYS_ORDERS: '/nativeBuysOrders' as const,
  NATIVE_BUYS_ORDER_DETAIL: '/nativeBuysOrderDetail' as const,

  // Depix (PIX on-ramp)
  DEPIX: '/depixScreen' as const,
  DEPIX_AMOUNT_ENTRY: '/depixAmountEntryScreen' as const,
  DEPIX_KYC: '/depixKycScreen' as const,
  DEPIX_QR: '/depixQrScreen' as const,

  // Gift Cards (Marketplace)
  GIFT_CARDS_USEBITCOIN: '/giftCardsUseBitcoinScreen' as const,
  GIFT_CARDS: '/giftCardsScreen' as const,
  GIFT_CARDS_PURCHASE: '/giftCardsPurchaseScreen' as const,
  GIFT_CARDS_ORDER_DETAILS: '/giftCardsOrderDetailsScreen' as const,

  // Other
  SAM_ROCK: '/samRockScreen' as const,
  DEBUG_DATABASE: '/debugDatabaseScreen' as const,
  MIGRATION_DIAGNOSTICS: '/migrationDiagnosticsScreen' as const,
  SUBACCOUNTS_DEBUG: '/subaccountsDebugScreen' as const,

  // Debug/Dev Screens (not in Flutter, only for React Native development)
  TESTING: '/testingScreen' as const,
  LIQUID_TEST_CHIP: '/liquidTestChipScreen' as const,
} as const;

export type RouteName = keyof RootStackParamList;

/**
 * Global navigation type augmentation
 * This allows TypeScript to provide autocomplete for navigation methods
 */
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace ReactNavigation {
    // eslint-disable-next-line @typescript-eslint/no-empty-object-type
    interface RootParamList extends RootStackParamList {}
  }
}
