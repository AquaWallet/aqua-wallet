import { AquaIcon } from '../../components/Icon/AquaIcon';
import type { MarketplaceTileIconSource } from '../../components/Tile/MarketplaceTileIcon';
import type { MarketplaceTileColor } from '../../components/Tile/marketplaceGradients';
import { useAppNavigation, Routes, HomeTab } from '../../navigation';
import type { RootStackParamList } from '../../navigation/types';
import {
  useAccount,
  useTranslation,
  GiftCardProviderId,
  hasNativeBuysProviders,
} from '../../services';
import { CHAPSMART_URL } from '../../config/urls';
import { SMS4SATS_ROUTE } from '../../plugins/sms4sats';
import { logger } from '../../utils/logger';

const LOG_TAG = 'MarketplaceTileRegistry';

export type TileConfig = MarketplaceTileIconSource & {
  title: string;
  subtitle: string;
  color: MarketplaceTileColor;
  isEnabled?: boolean;
  isComingSoon?: boolean;
  onTap?: () => void;
};

export function useMarketplaceTileRegistry(): Partial<Record<string, TileConfig[]>> {
  const navigation = useAppNavigation();
  const { isAuthenticated } = useAccount();
  const { t } = useTranslation();
  const handleChapSmart = () =>
    navigation.navigate(Routes.WEBVIEW, {
      url: CHAPSMART_URL,
      title: t('marketplaceTileChapSmartTitle'),
    });

  const requireJan3Auth = (action: () => void, returnTo?: keyof RootStackParamList) => () => {
    if (isAuthenticated) {
      action();
    } else {
      navigation.navigate(Routes.JAN3_LOGIN, { returnTo });
    }
  };

  return {
    swaps: [
      {
        color: 'swaps',
        title: t('marketplaceTileSwapsTitle'),
        subtitle: t('marketplaceTileSwapsSubtitle'),
        icon: AquaIcon.swap,
        onTap: () => navigation.navigate(Routes.HOME, { openTab: HomeTab.SWAP }),
      },
    ],
    buy_bitcoin: [
      {
        color: 'buySell',
        title: t('marketplaceTileBuySellTitle'),
        subtitle: t('marketplaceTileBuySellSubtitle'),
        icon: AquaIcon.bitcoinGeneric,
        isComingSoon: !hasNativeBuysProviders(),
        onTap: () => navigation.navigate(Routes.NATIVE_BUYS),
      },
    ],
    dolphin_card: [
      {
        color: 'dolphinCard',
        title: t('marketplaceTileDolphinCardTitle'),
        subtitle: t('marketplaceTileDolphinCardSubtitle'),
        icon: AquaIcon.card,
        onTap: requireJan3Auth(() => logger.log(LOG_TAG, 'TODO: Navigate to Dolphin Card')),
      },
    ],
    gift_cards: [
      {
        color: 'giftCards',
        title: t('marketplaceTileGiftCardsTitle'),
        subtitle: t('marketplaceTileGiftCardsSubtitle'),
        icon: AquaIcon.gift,
        onTap: () => navigation.navigate(Routes.GIFT_CARDS, { provider: GiftCardProviderId.TBC }),
      },
    ],
    gift_cards_bitgifted: [
      {
        // Same title and subtitle as the tbc tile so that we can change them when bitgifted is active if needed
        color: 'giftCards',
        title: t('marketplaceTileGiftCardsBitgiftedTitle'),
        subtitle: t('marketplaceTileGiftCardsBitgiftedSubtitle'),
        icon: AquaIcon.gift,
        onTap: () =>
          navigation.navigate(Routes.GIFT_CARDS, { provider: GiftCardProviderId.BITGIFTED }),
      },
    ],
    gift_cards_usebitcoin: [
      {
        color: 'useBitcoin',
        title: t('marketplaceTileGiftCardsUseBitcoinTitle'),
        subtitle: t('marketplaceTileGiftCardsUseBitcoinSubtitle'),
        icon: AquaIcon.useBitcoinBrandLogo,
        isLogo: true,
        logoColor: '#25B7BF',
        onTap: () => navigation.navigate(Routes.GIFT_CARDS_USEBITCOIN),
      },
    ],
    lendasat: [
      {
        color: 'loans',
        title: t('marketplaceTileLendTitle'),
        subtitle: t('marketplaceTileLendSubtitle'),
        icon: AquaIcon.loans,
        onTap: () => logger.log(LOG_TAG, 'TODO: Navigate to Lend'),
      },
    ],
    moneybadger: [
      {
        color: 'moneyBadger',
        title: t('marketplaceTileMoneyBadgerTitle'),
        subtitle: t('marketplaceTileMoneyBadgerSubtitle'),
        icon: AquaIcon.moneyBadgerBrandLogo,
        isLogo: true,
        logoColor: '#231F20',
        onTap: () => navigation.navigate(Routes.QR_SCANNER, { source: 'home' }),
      },
    ],
    chapsmart: [
      {
        color: 'chapSmart',
        title: t('marketplaceTileChapSmartTitle'),
        subtitle: t('marketplaceTileChapSmartSubtitle'),
        icon: AquaIcon.chapSmartBrandLogo,
        isLogo: true,
        logoColor: '#F27309',
        onTap: handleChapSmart,
      },
    ],
    top_up_depix: [
      {
        color: 'depix',
        title: t('marketplaceTileTopUpDepixTitle'),
        subtitle: t('marketplaceTileTopUpDepixSubtitle'),
        icon: AquaIcon.depixBrandLogo,
        isLogo: true,
        logoColor: '#74E0D0',
        onTap: requireJan3Auth(() => navigation.navigate(Routes.DEPIX), Routes.DEPIX),
      },
    ],
    communications: [
      {
        color: 'comms',
        title: t('marketplaceTileCommunicationsTitle'),
        subtitle: t('marketplaceTileCommunicationsSubtitle'),
        icon: AquaIcon.link,
        onTap: () => navigation.navigate(SMS4SATS_ROUTE),
      },
    ],
    haven_ai: [
      {
        color: 'havenAi',
        title: t('marketplaceTileHavenAiTitle'),
        subtitle: t('marketplaceTileHavenAiSubtitle'),
        icon: AquaIcon.havenAi,
      },
    ],
    stocks: [
      {
        color: 'stocks',
        title: t('marketplaceTileStocksTitle'),
        subtitle: t('marketplaceTileStocksSubtitle'),
        icon: AquaIcon.trendingUp,
      },
    ],
  };
}
