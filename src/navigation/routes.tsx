import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import type { RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationOptions, RootStackParamList } from './types';
import { Routes } from './types';
import { pluginRegistry } from '../plugins/PluginRegistry';
import { useAquaTheme } from '../theme/theme';

/**
 * Shared navigation options for screens whose primary CTA is a
 * `ConfirmationSlider` — the iOS swipe-back edge gesture conflicts with the
 * slider's horizontal drag, so we disable it on the whole route.
 */
export const CONFIRMATION_SLIDER_OPTIONS: NativeStackNavigationOptions = {
  gestureEnabled: false,
};

// Multi-step screens handle back internally, so native iOS swipe-back is disabled.
const MULTI_STEP_FLOW_OPTIONS: NativeStackNavigationOptions = {
  gestureEnabled: false,
};

import { SplashScreen } from '../screens/splash';
import { HomeScreen } from '../screens/home';
import { AssetTransactionsScreen, TransactionDetailsRouter } from '../screens/transactions';
import {
  RestoreWalletLandingScreen,
  RestoreWalletInputScreen,
  RestoreWalletReviewScreen,
} from '../screens/restore';
import { SelectRegionOnboardingScreen } from '../screens/onboarding/SelectRegionOnboardingScreen';
import {
  WalletDetailsScreen,
  ManageAssetsScreen,
  RegionSettingsScreen,
  LanguageSettingsScreen,
  NotesSettingsScreen,
  ThemeSettingsScreen,
  BlockExplorerSettingsScreen,
  ElectrumServerSettingsScreen,
  SecuritySettingsScreen,
  AutoLockSettingsScreen,
  HelpSupportScreen,
  UnitAndCurrencySettingsScreen,
  PriceSourceScreen,
  SeedPhraseWarningScreen,
  WalletRecoveryPhraseScreen,
  BackupQuizScreen,
  BackupInviteScreen,
  TestingScreen,
  LiquidTestChipScreen,
  AdvancedSettingsScreen,
  ExperimentalFeaturesScreen,
  DebugDatabaseScreen,
  MigrationDiagnosticsScreen,
  LoggerScreen,
  WatchOnlyExportScreen,
  WalletRecoveryQrScreen,
  AccountSettingsScreen,
} from '../screens/settings';
import { StoredWalletsScreen, EditWalletScreen, AddressListScreen } from '../screens/wallet';
import {
  SendMenuScreen,
  SendAssetScreen,
  CustomFeeScreen,
  UnitCurrencySelectionScreen,
  RbfFeeInputScreen,
} from '../screens/send';
import {
  ReceiveMenuScreen,
  ReceiveAssetScreen,
  ReceiveAmountScreen,
  ReceiveProviderScreen,
  LnurlWithdrawScreen,
  DirectPegInScreen,
} from '../screens/receive';
import { SwapReviewScreen, SwapOrdersScreen, SwapOrderDetailScreen } from '../screens/swap';
import { QrScannerScreen } from '../screens/qrscanner';
import { SetupPinScreen, CheckPinScreen } from '../screens/pin';
import { Jan3LoginScreen, Jan3OtpScreen } from '../screens/account';
import { LnAddressEditScreen } from '../screens/lightning-address/LnAddressEditScreen';
import { LnAddressGiftScreen } from '../screens/lightning-address/LnAddressGiftScreen';
import { IS_LN_ADDRESS_EDIT_AVAILABLE } from '../services/lightning-address/constants';
import {
  DepixDepositsListScreen,
  DepixAmountEntryScreen,
  DepixKycScreen,
  DepixDepositQrScreen,
} from '../screens/depix';
import {
  GiftCardsHomeScreen,
  GiftCardsUseBitcoinScreen,
  GiftCardPurchaseScreen,
  GiftCardOrderDetailsScreen,
} from '../screens/giftCards';
import {
  PokerchipBalanceScreen,
  PokerchipKeyEntryScreen,
  PokerchipScreen,
  PokerchipSweepScreen,
} from '../screens/pokerchip';
import { BtcPayServerScreen, SamRockScreen } from '../screens/samrock';
import { WebviewScreen, AssetSuccessScreen } from '../screens/shared';
import { BtcMapScreen } from '../screens/btcMap/BtcMapScreen';
import {
  NativeBuysScreen,
  NativeBuysOrderSuccessScreen,
  NativeBuysOrdersScreen,
  NativeBuysOrderDetailScreen,
} from '../screens/nativeBuys';
import { AddNoteScreen } from '../screens/shared';

/**
 * Helper function to create placeholder screen components
 * Creates a proper component reference to avoid inline function warnings
 */
const createPlaceholderScreen = (routeName: string): React.FC => {
  const Component: React.FC = () => {
    const { theme } = useAquaTheme();

    return (
      <View style={[styles.placeholder, { backgroundColor: theme.colors.surfaceBackground }]}>
        <Text style={[styles.placeholderText, { color: theme.colors.textPrimary }]}>
          {routeName}
        </Text>
        <Text style={[styles.placeholderSubtext, { color: theme.colors.textSecondary }]}>
          Screen not yet implemented
        </Text>
      </View>
    );
  };

  Component.displayName = `PlaceholderScreen(${routeName})`;
  return Component;
};

type RouteOptionsCallback = (props: {
  route: RouteProp<RootStackParamList, keyof RootStackParamList>;
}) => NativeStackNavigationOptions;

export const routeScreens: Array<{
  name: keyof RootStackParamList;
  component: React.ComponentType<Record<string, unknown>>;
  options?: NativeStackNavigationOptions | RouteOptionsCallback;
}> = [
  // Onboarding & Auth
  {
    name: Routes.SPLASH,
    component: SplashScreen,
  },
  {
    name: Routes.WALLET_BACKUP,
    component: BackupInviteScreen,
  },
  {
    name: Routes.WALLET_BACKUP_CONFIRMATION,
    component: BackupQuizScreen,
  },
  {
    name: Routes.WALLET_RESTORE,
    component: RestoreWalletLandingScreen,
  },
  {
    name: Routes.WALLET_RECOVERY_PHRASE,
    component: WalletRecoveryPhraseScreen,
  },
  {
    name: Routes.PIN_WARNING,
    component: createPlaceholderScreen('PIN Warning'),
  },
  {
    name: Routes.SETUP_PIN,
    component: SetupPinScreen,
    options: MULTI_STEP_FLOW_OPTIONS,
  },
  {
    name: Routes.CHECK_PIN,
    component: CheckPinScreen as React.ComponentType<Record<string, unknown>>,
    options: ({ route }) => {
      const params = route.params as RootStackParamList[typeof Routes.CHECK_PIN];
      return params?.noTransition ? { animation: 'none' } : {};
    },
  },
  {
    name: Routes.WALLET_PHRASE_WARNING,
    component: SeedPhraseWarningScreen,
  },
  {
    name: Routes.WALLET_RECOVERY_QR,
    component: WalletRecoveryQrScreen,
  },
  {
    name: Routes.WALLET_RESTORE_INPUT,
    component: RestoreWalletInputScreen,
    options: MULTI_STEP_FLOW_OPTIONS,
  },
  {
    name: Routes.WALLET_RESTORE_REVIEW,
    component: RestoreWalletReviewScreen,
  },
  {
    name: Routes.WALLET_RESTORED_SUCCESSFULLY,
    component: createPlaceholderScreen('Wallet Restored Successfully'),
  },
  {
    name: Routes.SELECT_REGION_ONBOARDING,
    component: SelectRegionOnboardingScreen,
  },
  {
    name: Routes.WALLET_CREATED_SUCCESSFULLY,
    component: createPlaceholderScreen('Wallet Created Successfully'),
  },

  // Main App
  {
    name: Routes.HOME,
    component: HomeScreen,
  },

  // Root & Core
  {
    name: Routes.LOGGER,
    component: LoggerScreen,
  },
  {
    name: Routes.ENV_SWITCH,
    component: createPlaceholderScreen('Environment Switch'),
  },
  {
    name: Routes.STORED_WALLETS,
    component: StoredWalletsScreen,
  },
  {
    name: Routes.EDIT_WALLET,
    component: EditWalletScreen,
  },
  {
    name: Routes.WEBVIEW,
    component: WebviewScreen,
  },
  {
    name: Routes.BTC_MAP,
    component: BtcMapScreen,
  },
  {
    name: Routes.ON_RAMP,
    component: createPlaceholderScreen('On Ramp'),
  },

  // Wallet & Assets
  {
    name: Routes.ASSET_TRANSACTIONS,
    component: AssetTransactionsScreen,
  },
  {
    name: Routes.ASSET_TRANSACTION_DETAILS,
    component: TransactionDetailsRouter,
  },
  {
    name: Routes.MANAGE_ASSETS,
    component: ManageAssetsScreen,
  },
  {
    name: Routes.ADD_ASSETS,
    component: createPlaceholderScreen('Add Assets'),
  },
  {
    name: Routes.DISPLAY_UNITS,
    component: createPlaceholderScreen('Display Units'),
  },

  // Send
  {
    name: Routes.SEND_MENU,
    component: SendMenuScreen,
  },
  {
    name: Routes.SEND_ASSET,
    component: SendAssetScreen,
    options: MULTI_STEP_FLOW_OPTIONS,
  },
  {
    name: Routes.SEND_ASSET_COMPLETE,
    component: createPlaceholderScreen('Send Complete'),
  },
  {
    name: Routes.ASSET_SUCCESS,
    component: AssetSuccessScreen,
  },
  {
    name: Routes.CUSTOM_FEE,
    component: CustomFeeScreen,
  },
  {
    name: Routes.ADD_NOTE,
    component: AddNoteScreen,
  },

  // Receive
  {
    name: Routes.RECEIVE_MENU,
    component: ReceiveMenuScreen,
  },
  {
    name: Routes.RECEIVE_ASSET,
    component: ReceiveAssetScreen,
  },
  {
    name: Routes.RECEIVE_AMOUNT,
    component: ReceiveAmountScreen,
  },
  {
    name: Routes.RECEIVE_PROVIDER,
    component: ReceiveProviderScreen,
  },
  {
    name: Routes.DIRECT_PEG_IN,
    component: DirectPegInScreen,
  },

  // Swap — SwapTab is inline in HomeScreen
  {
    name: Routes.SWAP_REVIEW,
    component: SwapReviewScreen,
    options: CONFIRMATION_SLIDER_OPTIONS,
  },
  {
    name: Routes.SWAP_ORDERS,
    component: SwapOrdersScreen,
  },
  {
    name: Routes.SWAP_ORDER_DETAIL,
    component: SwapOrderDetailScreen,
  },

  // Boltz
  {
    name: Routes.BOLTZ_SWAPS,
    component: createPlaceholderScreen('Boltz Swaps'),
  },
  {
    name: Routes.BOLTZ_SWAP_DETAIL,
    component: createPlaceholderScreen('Boltz Swap Detail'),
  },
  {
    name: Routes.LNURL_WITHDRAW,
    component: LnurlWithdrawScreen,
  },

  // QR & Scanning
  {
    name: Routes.QR_SCANNER,
    component: QrScannerScreen,
  },
  {
    name: Routes.TEXT_SCANNER,
    component: createPlaceholderScreen('Text Scanner'),
  },
  {
    name: Routes.SCAN,
    component: createPlaceholderScreen('Scan'),
  },
  {
    name: Routes.ADDRESS_SELECTION,
    component: createPlaceholderScreen('Address Selection'),
  },

  // Settings
  {
    name: Routes.LANGUAGE_SETTINGS,
    component: LanguageSettingsScreen,
  },
  {
    name: Routes.REGION_SETTINGS,
    component: RegionSettingsScreen,
  },
  {
    name: Routes.NOTES_SETTINGS,
    component: NotesSettingsScreen,
  },
  {
    name: Routes.EXCHANGE_RATE_SETTINGS,
    component: UnitAndCurrencySettingsScreen,
  },
  {
    name: Routes.PRICE_SOURCE,
    component: PriceSourceScreen,
  },
  {
    name: Routes.CONVERSION_CURRENCIES,
    component: createPlaceholderScreen('Conversion Currencies'),
  },
  {
    name: Routes.THEMES_SETTINGS,
    component: ThemeSettingsScreen,
  },
  {
    name: Routes.AUTO_LOCK_SETTINGS,
    component: AutoLockSettingsScreen,
  },
  {
    name: Routes.BLOCK_EXPLORER_SETTINGS,
    component: BlockExplorerSettingsScreen,
  },
  {
    name: Routes.ELECTRUM_SERVER_SETTINGS,
    component: ElectrumServerSettingsScreen,
  },
  {
    name: Routes.SECURITY_SETTINGS,
    component: SecuritySettingsScreen,
  },
  {
    name: Routes.ADVANCED_SETTINGS,
    component: AdvancedSettingsScreen,
  },
  {
    name: Routes.WALLET_SETTINGS,
    component: WalletDetailsScreen,
  },
  {
    name: Routes.HELP_SUPPORT,
    component: HelpSupportScreen,
  },
  {
    name: Routes.ACCOUNT_SETTINGS,
    component: AccountSettingsScreen,
  },
  ...(IS_LN_ADDRESS_EDIT_AVAILABLE
    ? [
        {
          name: Routes.LN_ADDRESS_EDIT,
          component: LnAddressEditScreen,
          options: CONFIRMATION_SLIDER_OPTIONS,
        },
      ]
    : []),
  {
    name: Routes.LN_ADDRESS_GIFT,
    component: LnAddressGiftScreen,
  },
  {
    name: Routes.EXPERIMENTAL_FEATURES,
    component: ExperimentalFeaturesScreen,
  },
  {
    name: Routes.BTCPAY_SERVER,
    component: BtcPayServerScreen,
  },

  // Wallet Management
  {
    name: Routes.ADDRESS_LIST,
    component: AddressListScreen,
  },
  {
    name: Routes.WATCH_ONLY_LIST,
    component: WatchOnlyExportScreen,
  },
  {
    name: Routes.UNIT_CURRENCY_SELECTION,
    component: UnitCurrencySelectionScreen,
  },

  // Lending
  {
    name: Routes.LOANS_LISTINGS,
    component: createPlaceholderScreen('Loans Listings'),
  },
  {
    name: Routes.CREATE_CONTRACT,
    component: createPlaceholderScreen('Create Contract'),
  },
  {
    name: Routes.CONTRACT_DETAILS,
    component: createPlaceholderScreen('Contract Details'),
  },
  {
    name: Routes.REPAY_CONTRACT,
    component: createPlaceholderScreen('Repay Contract'),
  },
  {
    name: Routes.WITHDRAW_COLLATERAL,
    component: createPlaceholderScreen('Withdraw Collateral'),
  },

  // Internal Transactions
  {
    name: Routes.INTERNAL_SEND_AMOUNT,
    component: createPlaceholderScreen('Internal Send Amount'),
  },
  {
    name: Routes.INTERNAL_SEND_REVIEW,
    component: createPlaceholderScreen('Internal Send Review'),
  },
  {
    name: Routes.INTERNAL_SEND_COMPLETE,
    component: createPlaceholderScreen('Internal Send Complete'),
  },

  // RBF
  {
    name: Routes.RBF_FEE_INPUT,
    component: RbfFeeInputScreen,
    options: CONFIRMATION_SLIDER_OPTIONS,
  },

  // Pokerchip
  {
    name: Routes.POKERCHIP,
    component: PokerchipScreen,
  },
  {
    name: Routes.POKERCHIP_BALANCE,
    component: PokerchipBalanceScreen,
  },
  {
    name: Routes.POKERCHIP_KEY_ENTRY,
    component: PokerchipKeyEntryScreen,
  },
  {
    name: Routes.POKERCHIP_SWEEP,
    component: PokerchipSweepScreen,
    // Without this the iOS back-edge gesture competes with the slider drag.
    options: CONFIRMATION_SLIDER_OPTIONS,
  },

  // Private Integrations
  {
    name: Routes.JAN3_LOGIN,
    component: Jan3LoginScreen,
  },
  {
    name: Routes.JAN3_OTP,
    component: Jan3OtpScreen,
  },
  {
    name: Routes.DEBIT_CARD_ONBOARDING,
    component: createPlaceholderScreen('Debit Card Onboarding'),
  },
  {
    name: Routes.DEBIT_CARD_MY_CARD,
    component: createPlaceholderScreen('My Debit Card'),
  },
  {
    name: Routes.DEBIT_CARD_TOP_UP,
    component: createPlaceholderScreen('Debit Card Top Up'),
  },
  {
    name: Routes.DEBIT_CARD_STYLE_SELECTION,
    component: createPlaceholderScreen('Debit Card Style'),
  },

  // Native Buys
  {
    name: Routes.NATIVE_BUYS,
    component: NativeBuysScreen,
  },
  {
    name: Routes.NATIVE_BUYS_ORDER_SUCCESS,
    component: NativeBuysOrderSuccessScreen,
  },
  {
    name: Routes.NATIVE_BUYS_ORDERS,
    component: NativeBuysOrdersScreen,
  },
  {
    name: Routes.NATIVE_BUYS_ORDER_DETAIL,
    component: NativeBuysOrderDetailScreen,
  },

  // Depix (PIX on-ramp)
  {
    name: Routes.DEPIX,
    component: DepixDepositsListScreen,
  },
  {
    name: Routes.DEPIX_AMOUNT_ENTRY,
    component: DepixAmountEntryScreen,
  },
  {
    name: Routes.DEPIX_KYC,
    component: DepixKycScreen,
  },
  {
    name: Routes.DEPIX_QR,
    component: DepixDepositQrScreen,
  },

  // Gift Cards (Marketplace)
  {
    name: Routes.GIFT_CARDS_USEBITCOIN,
    component: GiftCardsUseBitcoinScreen,
  },
  {
    name: Routes.GIFT_CARDS,
    component: GiftCardsHomeScreen,
  },
  {
    name: Routes.GIFT_CARDS_PURCHASE,
    component: GiftCardPurchaseScreen,
    options: CONFIRMATION_SLIDER_OPTIONS,
  },
  {
    name: Routes.GIFT_CARDS_ORDER_DETAILS,
    component: GiftCardOrderDetailsScreen,
  },

  // Other
  {
    name: Routes.SAM_ROCK,
    component: SamRockScreen,
  },
  {
    name: Routes.DEBUG_DATABASE,
    component: DebugDatabaseScreen,
  },
  {
    name: Routes.MIGRATION_DIAGNOSTICS,
    component: MigrationDiagnosticsScreen,
  },
  {
    name: Routes.SUBACCOUNTS_DEBUG,
    component: createPlaceholderScreen('Subaccounts Debug'),
  },

  // Debug/Dev Screens
  {
    name: Routes.TESTING,
    component: TestingScreen,
  },
  {
    name: Routes.LIQUID_TEST_CHIP,
    component: LiquidTestChipScreen,
  },

  // Plugin screens — registered dynamically from the registry.
  // To add a plugin screen, register the plugin in src/plugins/registry.ts
  // and add its route type to PluginRouteParams in navigation/types.ts.
  ...pluginRegistry.getScreenRegistrations().map(({ routeKey, component }) => ({
    name: routeKey as keyof RootStackParamList,
    component: component as React.ComponentType<Record<string, unknown>>,
  })),
];

const styles = StyleSheet.create({
  placeholder: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  placeholderText: {
    fontSize: 24,
    fontWeight: '600',
    marginBottom: 8,
    textAlign: 'center',
  },
  placeholderSubtext: {
    fontSize: 16,
    textAlign: 'center',
  },
});
