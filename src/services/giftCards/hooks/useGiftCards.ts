import { useState } from 'react';
import type { RouteProp } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import { Routes, useAppNavigation, useRoute, type RootStackParamList } from '../../../navigation';
import { ALL_CATEGORIES, FAVORITE_CARDS, giftCardCategoryLabel } from '../categories';
import { giftCardService } from '../GiftCardService';
import type {
  GiftCardFilterOption,
  GiftCardOrderSummary,
  GiftCardSummary,
  GiftCardsTab,
} from '../types';
import { useApp } from '../../useApp';
import { useWalletSettings } from '../../settings/hooks/useWalletSettings';
import { useGiftCardCatalog } from './useGiftCardCatalog';
import { useGiftCardOrders } from './useGiftCardOrders';
import { useSavedGiftCards } from './useSavedGiftCards';

/**
 * What the Buy tab shows. A single discriminant so the states cannot overlap —
 * with booleans, "no region" and "loading" are both true on first mount and
 * only the branch order decides which wins.
 */
export type GiftCardsBuyState =
  | { kind: 'needsRegion' }
  | { kind: 'loading' }
  | { kind: 'empty'; reason: 'noResults' | 'regionEmpty' | 'noFavorites' }
  | { kind: 'ready'; products: GiftCardSummary[] };

export interface GiftCardsController {
  tab: GiftCardsTab;
  setTab: (tab: GiftCardsTab) => void;
  tabOptions: { value: GiftCardsTab; label: string }[];
  search: string;
  onSearchChange: (value: string) => void;
  buyCategory: string;
  setBuyCategory: (value: string) => void;
  buyCategoryOptions: GiftCardFilterOption[];
  buyState: GiftCardsBuyState;
  orders: GiftCardOrderSummary[];
  isLoadingOrders: boolean;
  /** The catalog's or the order list's failure, whichever came first. */
  error: Error | null;
  retry: () => void;
  region?: string;
  onRegionPress: () => void;
  onProductPress: (product: GiftCardSummary) => void;
  onOrderPress?: (order: GiftCardOrderSummary) => void;
}

export function useGiftCards(): GiftCardsController {
  const navigation = useAppNavigation();
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.GIFT_CARDS>>();
  const { t } = useTranslation();
  const { currentWallet } = useApp();
  const { region, referenceCurrency } = useWalletSettings(currentWallet?.id ?? '');
  const country = region ?? '';
  const { provider, initialTab = 'buy' } = route.params;
  const [tab, setTab] = useState<GiftCardsTab>(initialTab);
  const [search, setSearch] = useState('');
  const [buyCategory, setBuyCategory] = useState(ALL_CATEGORIES);

  const catalog = useGiftCardCatalog(provider, country, referenceCurrency);
  const { cards: savedCards, isLoading: isLoadingSaved } = useSavedGiftCards(provider);
  const orders = useGiftCardOrders(provider, tab === 'your');

  const searchLower = search.trim().toLowerCase();

  const favoriteIds = new Set(savedCards.map(card => card.cardId));

  const tabOptions = [
    { value: 'buy' as const, label: t('giftCardTabBuyCards') },
    { value: 'your' as const, label: t('giftCardTabYourCards') },
  ];

  const availableCategories = [...new Set(catalog.products.flatMap(product => product.categories))];

  // Categories differ per region, so a chip selected before a region change can
  // vanish from the list. Derive the active one instead of holding stale state:
  // otherwise the grid silently filters to nothing with no chip shown selected.
  const activeCategory =
    buyCategory === FAVORITE_CARDS || availableCategories.includes(buyCategory)
      ? buyCategory
      : ALL_CATEGORIES;
  const showsFavorites = activeCategory === FAVORITE_CARDS;

  const buyCategoryOptions: GiftCardFilterOption[] = [
    { value: ALL_CATEGORIES, label: t('giftCardCategoryAll') },
    { value: FAVORITE_CARDS, label: t('giftCardFavoritesSectionTitle') },
    ...availableCategories
      .map(category => ({ value: category, label: giftCardCategoryLabel(category) }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  ];

  const buyProducts = catalog.products.filter(product => {
    const matchesSearch = !searchLower || product.name.toLowerCase().includes(searchLower);
    const matchesFilter = showsFavorites
      ? favoriteIds.has(product.id)
      : activeCategory === ALL_CATEGORIES || product.categories.includes(activeCategory);
    return matchesSearch && matchesFilter;
  });

  const filteredOrders = orders.orders.filter(
    order => !searchLower || order.name.toLowerCase().includes(searchLower),
  );

  const onRegionPress = () => {
    navigation.navigate(Routes.REGION_SETTINGS);
  };

  const onProductPress = (product: GiftCardSummary) => {
    navigation.navigate(Routes.GIFT_CARDS_PURCHASE, { provider, cardId: product.id });
  };

  const onOrderPress = giftCardService.deviceOrders(provider)
    ? (order: GiftCardOrderSummary) =>
        navigation.navigate(Routes.GIFT_CARDS_ORDER_DETAILS, {
          provider: order.provider,
          orderId: order.uuid,
        })
    : undefined;

  const buyState = ((): GiftCardsBuyState => {
    if (!country) {
      return { kind: 'needsRegion' };
    }
    if (showsFavorites && isLoadingSaved) {
      return { kind: 'loading' };
    }
    if (showsFavorites && savedCards.length === 0) {
      return { kind: 'empty', reason: 'noFavorites' };
    }
    if (catalog.isLoading) {
      return { kind: 'loading' };
    }
    if (buyProducts.length === 0) {
      if (catalog.products.length === 0) {
        return { kind: 'empty', reason: 'regionEmpty' };
      }
      // Favorites are matched against this region's catalog, so a card saved elsewhere counts as none.
      if (showsFavorites && !catalog.products.some(product => favoriteIds.has(product.id))) {
        return { kind: 'empty', reason: 'noFavorites' };
      }
      return { kind: 'empty', reason: 'noResults' };
    }
    return { kind: 'ready', products: buyProducts };
  })();

  const retry = () => {
    catalog.retry();
    orders.retry();
  };

  return {
    tab,
    setTab,
    tabOptions,
    search,
    onSearchChange: setSearch,
    buyCategory: activeCategory,
    setBuyCategory,
    buyCategoryOptions,
    buyState,
    orders: filteredOrders,
    isLoadingOrders: orders.isLoading,
    error: catalog.error ?? orders.error,
    retry,
    region,
    onRegionPress,
    onProductPress,
    onOrderPress,
  };
}
