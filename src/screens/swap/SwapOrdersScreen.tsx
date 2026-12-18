import React, { useState, useCallback, useEffect } from 'react';
import { View, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAquaTheme } from '../../theme/theme';
import {
  AquaText,
  AquaTopAppBar,
  AquaSearchField,
  AquaIcon,
  AquaRefreshFlatList,
  EmptyListState,
} from '../../components';

import { SwapOrderListItem } from '../../components/swap/SwapOrderListItem';
import { useSwapOrders, useTranslation, useUtils, type SwapOrderFilterType } from '../../services';
import { useAppNavigation, Routes } from '../../navigation';
import type { SwapOrder } from '../../services/database/models/SwapOrder';

const LIST_TOP_INSET = 16;

interface TabButtonProps {
  label: string;
  active: boolean;
  onPress: () => void;
}

const TabButton: React.FC<TabButtonProps> = ({ label, active, onPress }) => {
  const { theme } = useAquaTheme();

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      style={[
        styles.tabButton,
        {
          backgroundColor: active ? theme.colors.accentBrand : theme.colors.surfaceSecondary,
        },
      ]}
    >
      <AquaText.body2SemiBold
        text={label}
        style={{
          color: active ? theme.colors.textInverse : theme.colors.textSecondary,
        }}
      />
    </TouchableOpacity>
  );
};

export const SwapOrdersScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const { units, date } = useUtils();

  const [activeTab, setActiveTab] = useState<SwapOrderFilterType>('active');
  const [searchQuery, setSearchQuery] = useState('');
  const [isPullRefreshing, setIsPullRefreshing] = useState(false);

  const { orders, isLoading, hasMore, loadMore, refresh } = useSwapOrders({
    filter: activeTab,
    searchQuery: searchQuery.trim() || undefined,
  });

  useEffect(() => {
    setSearchQuery('');
  }, [activeTab]);

  const isProgrammaticRefreshing = isLoading && orders.length === 0 && !isPullRefreshing;

  const handlePullRefresh = useCallback(async () => {
    setIsPullRefreshing(true);
    try {
      await refresh();
    } finally {
      setIsPullRefreshing(false);
    }
  }, [refresh]);

  const handleOrderPress = useCallback(
    (order: SwapOrder) => {
      navigation.navigate(Routes.SWAP_ORDER_DETAIL, { orderId: order.orderId });
    },
    [navigation],
  );

  const renderItem = useCallback(
    ({ item }: { item: SwapOrder }) => (
      <SwapOrderListItem order={item} onPress={handleOrderPress} units={units} date={date} />
    ),
    [handleOrderPress, units, date],
  );

  const keyExtractor = useCallback((item: SwapOrder) => item.orderId, []);

  const renderFooter = useCallback(() => {
    if (!hasMore || orders.length === 0) return null;

    return (
      <View style={styles.footerContainer}>
        <ActivityIndicator size="small" color={theme.colors.accentBrand} />
      </View>
    );
  }, [hasMore, orders.length, theme.colors.accentBrand]);

  const handleSearchChange = useCallback((value: string) => {
    setSearchQuery(value);
  }, []);

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['right', 'bottom', 'left']}
    >
      <AquaTopAppBar
        title={t('swapOrders')}
        showBackButton
        onBackPressed={() => navigation.goBack()}
      />

      <View style={styles.content}>
        <View style={styles.tabBar}>
          <TabButton
            label={t('swapOrdersTabActive')}
            active={activeTab === 'active'}
            onPress={() => setActiveTab('active')}
          />
          <TabButton
            label={t('swapOrdersTabHistory')}
            active={activeTab === 'history'}
            onPress={() => setActiveTab('history')}
          />
        </View>

        <AquaSearchField
          hint={t('swapOrdersSearchHint')}
          onChanged={handleSearchChange}
          debounceTime={400}
        />

        <AquaRefreshFlatList
          data={orders}
          renderItem={renderItem}
          keyExtractor={keyExtractor}
          onRefresh={handlePullRefresh}
          refreshing={isPullRefreshing}
          indicatorOffset={LIST_TOP_INSET / 2}
          refreshEnabled={!isProgrammaticRefreshing}
          onEndReached={loadMore}
          onEndReachedThreshold={0.5}
          ListFooterComponent={renderFooter}
          ListEmptyComponent={
            !isLoading ? (
              <EmptyListState
                icon={<AquaIcon.swap size={24} color={theme.colors.textTertiary} />}
                title={
                  activeTab === 'active'
                    ? t('swapOrdersEmptyActiveTitle')
                    : t('swapOrdersEmptyHistoryTitle')
                }
                subtitle={
                  activeTab === 'active'
                    ? t('swapOrdersEmptyActiveSubtitle')
                    : t('swapOrdersEmptyHistorySubtitle')
                }
              />
            ) : undefined
          }
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
        />
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flex: 1,
    padding: 16,
  },
  tabBar: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  tabButton: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: {
    flexGrow: 1,
    paddingTop: LIST_TOP_INSET,
  },
  footerContainer: {
    paddingVertical: 16,
    alignItems: 'center',
  },
});
