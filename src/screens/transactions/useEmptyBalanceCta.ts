import { useEffect } from 'react';
import { useRoute, type RouteProp } from '@react-navigation/native';
import { useAppNavigation, Routes, HomeTab, type RootStackParamList } from '../../navigation';
import {
  useAccount,
  useLightningAddress,
  useFeatureFlags,
  hasNativeBuysProviders,
  Asset,
  AssetId,
} from '../../services';
import { getEmptyBalanceCtas, type CtaActionType } from '../../components';

export function useEmptyBalanceCta(asset: Asset, balance: number, hasAnyTransactions: boolean) {
  const navigation = useAppNavigation();
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.ASSET_TRANSACTIONS>>();
  const { isAuthenticated } = useAccount();
  const lnAddress = useLightningAddress();
  const { isLnAddressEnabled } = useFeatureFlags();
  const assetId = asset.id;

  const showCarousel = getEmptyBalanceCtas(asset) !== null && balance === 0 && !hasAnyTransactions;

  const conditions = {
    isLnAddressEnabled,
    hasNativeBuysProvider: hasNativeBuysProviders(),
  };

  const openLnAddress = () => {
    if (lnAddress?.isActive) {
      navigation.navigate(Routes.RECEIVE_ASSET, { assetId: AssetId.LIGHTNING });
    } else if (!isAuthenticated) {
      navigation.navigate(Routes.JAN3_LOGIN, {
        returnTo: Routes.ASSET_TRANSACTIONS,
        returnParams: { openLnAddressSetup: true },
      });
    } else if (lnAddress) {
      navigation.navigate(Routes.LN_ADDRESS_GIFT);
    } else {
      navigation.navigate(Routes.ACCOUNT_SETTINGS);
    }
  };

  const openLnAddressAfterLogin = route.params.openLnAddressSetup === true && isAuthenticated;

  useEffect(() => {
    if (!openLnAddressAfterLogin) return;
    navigation.setParams({ openLnAddressSetup: undefined });
    openLnAddress();
  });

  const onAction = (action: CtaActionType) => {
    switch (action) {
      case 'buyBitcoin':
        navigation.navigate(Routes.NATIVE_BUYS);
        break;
      case 'shareAddress':
        navigation.navigate(Routes.RECEIVE_ASSET, { assetId, autoCopy: true });
        break;
      case 'receiveLbtc':
        navigation.navigate(Routes.RECEIVE_ASSET, { assetId });
        break;
      case 'shareLightningInvoice':
        navigation.navigate(Routes.RECEIVE_AMOUNT, {
          assetId: AssetId.LIGHTNING,
          isAmountCompulsory: true,
          autoCopy: true,
        });
        break;
      case 'shareLnAddress':
        openLnAddress();
        break;
      case 'swapBtcToLbtc':
        navigation.navigate(Routes.HOME, {
          openTab: HomeTab.SWAP,
          swapDeliverAssetId: AssetId.BTC,
          swapReceiveAssetId: AssetId.LBTC,
        });
        break;
      case 'receiveUsdt':
        // Direct Liquid USDt address (not the chain selector).
        navigation.navigate(Routes.RECEIVE_ASSET, { assetId });
        break;
      case 'shareUsdtAddress':
        // Existing USDt chain-selection screen.
        navigation.navigate(Routes.RECEIVE_MENU, { filterAssetId: assetId });
        break;
      case 'swapUsdt':
        navigation.navigate(Routes.HOME, {
          openTab: HomeTab.SWAP,
          swapDeliverAssetId: AssetId.LBTC,
          swapReceiveAssetId: AssetId.USDT_LIQUID,
        });
        break;
      case 'receiveDepix':
        navigation.navigate(Routes.RECEIVE_ASSET, { assetId });
        break;
      case 'shareDepixAddress':
        navigation.navigate(Routes.RECEIVE_ASSET, { assetId, autoCopy: true });
        break;
      case 'swapDepix':
        navigation.navigate(Routes.HOME, {
          openTab: HomeTab.SWAP,
          swapDeliverAssetId: AssetId.LBTC,
          swapReceiveAssetId: AssetId.DEPIX,
        });
        break;
    }
  };

  return { showCarousel, conditions, onAction };
}
