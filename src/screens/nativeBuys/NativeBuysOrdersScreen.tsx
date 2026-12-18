import React, { useCallback } from 'react';
import { View, ScrollView, StyleSheet, TouchableOpacity, ListRenderItem } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AquaTopAppBar,
  AquaListItem,
  AquaRefreshFlatList,
  AquaText,
  EmptyListState,
  AquaIcon,
} from '../../components';
import { useAquaTheme } from '../../theme/theme';
import { useAppNavigation, Routes } from '../../navigation';
import {
  formatRampPayAmount,
  formatRampReceiveAmount,
  useNativeBuysOrders,
  useUtils,
  useTranslation,
  getProviderName,
} from '../../services';
import type { RampOrderListItem } from '../../services/nativeBuys/types';
import { getRampOrderStatusLabel } from '../../services/nativeBuys/orderStatusUtils';

interface FilterChipProps {
  label: string;
  active: boolean;
  onPress: () => void;
}

const FilterChip: React.FC<FilterChipProps> = ({ label, active, onPress }) => {
  const { theme } = useAquaTheme();
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      style={[
        styles.filterChip,
        { backgroundColor: active ? theme.colors.accentBrand : theme.colors.surfaceSecondary },
      ]}
    >
      <AquaText.caption1SemiBold
        text={label}
        style={{ color: active ? theme.colors.textInverse : theme.colors.textSecondary }}
      />
    </TouchableOpacity>
  );
};

export const NativeBuysOrdersScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const { date, displayUnit, currency } = useUtils();

  const {
    filteredOrders,
    availableStatuses,
    availableProviders,
    selectedStatus,
    selectedProvider,
    setSelectedStatus,
    setSelectedProvider,
    isLoading,
    error,
    refresh,
  } = useNativeBuysOrders();

  const handleBack = useCallback(() => {
    if (navigation.canGoBack()) {
      navigation.pop();
      return;
    }
    navigation.navigate(Routes.HOME);
  }, [navigation]);

  const renderItem: ListRenderItem<RampOrderListItem> = useCallback(
    ({ item }) => (
      <AquaListItem
        title={formatRampPayAmount(item)}
        titleTrailing={formatRampReceiveAmount(item, displayUnit, currency)}
        subtitle={date.timeAgo(new Date(item.createdAt).getTime())}
        subtitleTrailing={getRampOrderStatusLabel(item.orderStatus, t)}
        onTap={() => navigation.navigate(Routes.NATIVE_BUYS_ORDER_DETAIL, { order: item })}
      />
    ),
    [date, displayUnit, currency, navigation, t],
  );

  const keyExtractor = useCallback(
    (item: RampOrderListItem) =>
      item.orderId ??
      item.orderIdOnProvider ??
      `${item.providerId}:${item.createdAt}:${item.amountToPay}`,
    [],
  );

  const listHeader = (
    <>
      {availableProviders.length > 0 && (
        <View style={styles.filterSection}>
          <AquaText.caption1SemiBold
            text={t('provider')}
            style={{ color: theme.colors.textTertiary, marginBottom: 8 }}
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={styles.chipRow}>
              <FilterChip
                label={t('nativeBuysOrdersAllFilter')}
                active={selectedProvider === null}
                onPress={() => setSelectedProvider(null)}
              />
              {availableProviders.map(p => (
                <FilterChip
                  key={p}
                  label={getProviderName(p)}
                  active={selectedProvider === p}
                  onPress={() => setSelectedProvider(selectedProvider === p ? null : p)}
                />
              ))}
            </View>
          </ScrollView>
        </View>
      )}

      {availableStatuses.length > 0 && (
        <View style={styles.filterSection}>
          <AquaText.caption1SemiBold
            text={t('status')}
            style={{ color: theme.colors.textTertiary, marginBottom: 8 }}
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={styles.chipRow}>
              <FilterChip
                label={t('nativeBuysOrdersAllFilter')}
                active={selectedStatus === null}
                onPress={() => setSelectedStatus(null)}
              />
              {availableStatuses.map(s => (
                <FilterChip
                  key={s}
                  label={getRampOrderStatusLabel(s, t)}
                  active={selectedStatus === s}
                  onPress={() => setSelectedStatus(selectedStatus === s ? null : s)}
                />
              ))}
            </View>
          </ScrollView>
        </View>
      )}
    </>
  );

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['right', 'bottom', 'left']}
    >
      <AquaTopAppBar title={t('nativeBuysOrdersTitle')} showBackButton onBackPressed={handleBack} />
      <AquaRefreshFlatList
        data={filteredOrders}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        onRefresh={refresh}
        refreshing={isLoading && filteredOrders.length === 0}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={
          !isLoading ? (
            error ? (
              <EmptyListState
                icon={<AquaIcon.warning size={24} color={theme.colors.accentDanger} />}
                title={t('nativeBuysOrdersError')}
                subtitle={t('nativeBuysOrdersPullToRefresh')}
              />
            ) : (
              <EmptyListState
                icon={<AquaIcon.loans size={24} color={theme.colors.textTertiary} />}
                title={t('nativeBuysOrdersEmpty')}
              />
            )
          ) : undefined
        }
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: 16,
  },
  listContent: {
    flexGrow: 1,
  },
  filterSection: {
    marginBottom: 16,
  },
  chipRow: {
    flexDirection: 'row',
    gap: 8,
  },
  filterChip: {
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 20,
  },
});
