import React from 'react';
import type { TFunction } from 'i18next';
import { AquaIcon } from '../../components/Icon/AquaIcon';
import type { RingedIconVariant } from '../../components';
import { navigationRef } from '../../navigation/navigationRef';
import { popToScreen } from '../../navigation/navUtils';
import { Routes, HomeTab } from '../../navigation/types';
import type { AquaTheme } from '../../theme/theme';
import type { AssetId } from '../../services/wallet/types';

interface SwapRetryParams {
  deliverAssetId: AssetId;
  receiveAssetId: AssetId;
  amount: number;
}

export type AppSheet =
  | { type: 'walletCreated' }
  | { type: 'walletRestored' }
  | { type: 'backupVerified' }
  | { type: 'jan3AccountLinked' }
  | { type: 'swapInitiated'; orderId?: string }
  | { type: 'swapComplete'; orderId?: string }
  | { type: 'swapFailed'; message: string; detail?: string; retry?: SwapRetryParams };

interface AppSheetButton {
  text: string;
  /** Runs once the sheet is fully hidden. */
  action?: () => void;
}

interface AppSheetContent {
  title: string;
  message: string;
  icon?: React.ReactNode;
  iconVariant?: RingedIconVariant;
  illustration?: React.ReactNode;
  expandableDetails?: string;
  primary: AppSheetButton;
  secondary?: AppSheetButton;
}

interface AppSheetContentDeps {
  t: TFunction;
  theme: AquaTheme;
}

export function appSheetContent(
  sheet: AppSheet,
  { t, theme }: AppSheetContentDeps,
): AppSheetContent {
  const successIcon = <AquaIcon.checkCircle color={theme.colors.textInverse} size={24} />;
  const viewReceipt = (orderId: string | undefined): AppSheetButton | undefined =>
    !orderId
      ? undefined
      : {
          text: t('commonSwapViewReceipt'),
          action: () => navigationRef.navigate(Routes.SWAP_ORDER_DETAIL, { orderId }),
        };

  switch (sheet.type) {
    case 'walletRestored':
      return {
        title: t('homeWalletRestoredTitle'),
        message: t('homeWalletRestoredMessage'),
        icon: successIcon,
        iconVariant: 'info',
        primary: { text: t('gotIt') },
      };
    case 'walletCreated':
      return {
        title: t('homeWalletCreatedTitle'),
        message: t('homeWalletCreatedMessage'),
        icon: successIcon,
        iconVariant: 'info',
        primary: { text: t('gotIt') },
        secondary: {
          text: t('backupSeedPhrase'),
          // Not via the reminder screen: leaving that one counts as a skip.
          action: () =>
            navigationRef.navigate(Routes.WALLET_PHRASE_WARNING, { isOnboarding: true }),
        },
      };
    case 'backupVerified':
      return {
        title: t('homeBackupVerifiedTitle'),
        message: t('homeBackupVerifiedMessage'),
        icon: successIcon,
        iconVariant: 'info',
        primary: { text: t('gotIt') },
      };
    case 'jan3AccountLinked':
      return {
        title: t('homeJan3AccountTitle'),
        message: t('homeJan3AccountMessage'),
        illustration: (
          <AquaIcon.jan3Logo
            size={88}
            mainColor={theme.colors.textPrimary}
            secondaryColor={theme.colors.textSecondary}
          />
        ),
        primary: { text: t('commonGotIt') },
      };
    case 'swapInitiated':
      return {
        title: t('homeSwapInitiatedTitle'),
        message: t('homeSwapInitiatedMessage'),
        icon: <AquaIcon.pending color={theme.colors.textSecondary} size={24} />,
        iconVariant: 'normal',
        primary: { text: t('commonGotIt') },
        secondary: viewReceipt(sheet.orderId),
      };
    case 'swapComplete':
      return {
        title: t('homeSwapCompleteTitle'),
        message: t('homeSwapCompleteMessage'),
        icon: successIcon,
        iconVariant: 'info',
        primary: { text: t('commonGotIt') },
        secondary: viewReceipt(sheet.orderId),
      };
    case 'swapFailed': {
      const { message, detail, retry } = sheet;
      return {
        title: t('homeSwapFailedTitle'),
        message,
        expandableDetails: detail,
        icon: <AquaIcon.warning color={theme.colors.textInverse} size={24} />,
        iconVariant: 'warning',
        primary: {
          text: t('tryAgain'),
          action: () =>
            navigationRef.dispatch(
              popToScreen(
                Routes.HOME,
                {
                  openTab: HomeTab.SWAP,
                  swapDeliverAssetId: retry?.deliverAssetId,
                  swapReceiveAssetId: retry?.receiveAssetId,
                  swapAmount: retry?.amount,
                },
                { mergeParams: true },
              ),
            ),
        },
        secondary: {
          text: t('commonContactSupport'),
          action: () => navigationRef.navigate(Routes.HELP_SUPPORT),
        },
      };
    }
  }
}
