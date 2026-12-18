/**
 * Browse all previously-used addresses for a given wallet network (Bitcoin or Liquid).
 *
 * - Used/Unused tabs with search over the fully pre-loaded lists.
 * - Display is paginated client-side over the in-memory dataset.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import { RouteProp, useRoute } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  AquaAddressRow,
  AquaCard,
  AquaDivider,
  AquaRefreshFlatList,
  AquaSearchField,
  AquaIcon,
  AquaSegmentedControl,
  type AquaSegmentedControlOption,
  AquaSkeleton,
  AquaText,
  AquaTopAppBar,
  EmptyListState,
  useAquaToast,
} from '../../components';
import { Routes, useAppNavigation } from '../../navigation';
import type { RootStackParamList } from '../../navigation/types';
import { useApp, useTranslation, useWallet } from '../../services';
import type { GdkPreviousAddress } from '../../services/gdk/models/GdkConfig';
import type { GdkTransaction } from '../../services/gdk/models/GdkTransaction';
import { Asset, AssetId } from '../../services/wallet/types';
import { useAquaTheme } from '../../theme/theme';
import { logger } from '../../utils/logger';

const LOG_TAG = 'AddressListScreen';

// Display-side page size: how many rows each end-reached batch reveals.
const PAGE_SIZE = 20;

const LIST_TOP_INSET = 24;

// Enough rows to fill the list area on any screen; the skeleton container clips the rest.
const SKELETON_ROWS = 10;

type AddressUsageTab = 'used' | 'unused';

const splitByUsage = (list: GdkPreviousAddress[]) => {
  const used: GdkPreviousAddress[] = [];
  const unused: GdkPreviousAddress[] = [];
  for (const addr of list) {
    if ((addr.tx_count ?? 0) > 0) used.push(addr);
    else unused.push(addr);
  }
  return { used, unused };
};

// Own receiving addresses seen in cached transactions: a rough size of the Used tab before it loads.
const countReceivingAddresses = (txs: GdkTransaction[]) => {
  const seen = new Set<string>();
  for (const tx of txs) {
    for (const output of tx.outputs ?? []) {
      if (output.is_relevant && !output.is_internal)
        seen.add(`${output.subaccount}:${output.pointer}`);
    }
  }
  return seen.size;
};

const filterByQuery = (list: GdkPreviousAddress[], query: string): GdkPreviousAddress[] => {
  const q = query.trim().toLowerCase();
  if (!q) return list;
  return list.filter(addr => addr.address.toLowerCase().includes(q));
};

interface AddressRowProps {
  address: GdkPreviousAddress;
  onCopy: (value: string) => void;
  isFirst: boolean;
  isLast: boolean;
}

const AddressRow: React.FC<AddressRowProps> = ({ address, onCopy, isFirst, isLast }) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  // Liquid returns blinded `address` + `unblinded_address`; the blinded one is
  // what users share, so show it. For Bitcoin, `address` is the only field.
  const displayAddress = address.address;
  const txCount = address.tx_count ?? 0;

  return (
    <AquaCard.surface
      elevation={0}
      borderRadius={0}
      style={{
        ...styles.row,
        ...(isFirst ? styles.firstRow : undefined),
        ...(isLast ? styles.lastRow : undefined),
      }}
    >
      <View
        style={[
          styles.txBadge,
          {
            backgroundColor: theme.colors.surfaceSecondary,
            borderColor: theme.colors.surfaceBorderPrimary,
          },
        ]}
      >
        <AquaText.caption1SemiBold
          text={t('addressListTxCount', { count: txCount })}
          style={{ color: theme.colors.textSecondary }}
          maxLines={1}
        />
      </View>
      <AquaAddressRow
        address={displayAddress}
        onCopy={onCopy}
        copyAccessibilityLabel={t('addressListCopyAddress')}
      />
    </AquaCard.surface>
  );
};

const AddressRowSkeleton: React.FC<{ addressLines: number }> = ({ addressLines }) => (
  <AquaCard.surface elevation={0} borderRadius={0} style={styles.row}>
    <AquaSkeleton.Box width={40} height={40} />
    <View style={styles.addressContainer}>
      <AquaSkeleton.Text lines={addressLines} height={16} lineSpacing={6} lastLineWidth="60%" />
    </View>
    <AquaSkeleton.Box width={18} height={18} />
  </AquaCard.surface>
);

const LoadingState: React.FC<{ rows: number; addressLines: number }> = ({ rows, addressLines }) => {
  const { theme } = useAquaTheme();
  return (
    <AquaSkeleton.Group>
      <View style={[styles.listCard, { backgroundColor: theme.colors.surfacePrimary }]}>
        {Array.from({ length: rows }).map((_, i) => (
          <React.Fragment key={i}>
            {i > 0 && <ItemSeparator />}
            <AddressRowSkeleton addressLines={addressLines} />
          </React.Fragment>
        ))}
      </View>
    </AquaSkeleton.Group>
  );
};

const ItemSeparator: React.FC = () => {
  const { theme } = useAquaTheme();
  return <AquaDivider color={theme.colors.surfaceBorderPrimary} />;
};

export const AddressListScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.ADDRESS_LIST>>();
  const { showToast } = useAquaToast();
  const { getLiquidNetwork, getBitcoinNetwork } = useApp();
  const { assets, getTransactions } = useWallet();
  const { t } = useTranslation();

  const asset = Asset.fromId(route.params?.assetId ?? AssetId.BTC);
  const network = asset.isLiquidNetwork() ? getLiquidNetwork() : getBitcoinNetwork();
  const addressLines = asset.isLiquidNetwork() ? 3 : 2;

  const [usedAddresses, setUsedAddresses] = useState<GdkPreviousAddress[]>([]);
  const [unusedAddresses, setUnusedAddresses] = useState<GdkPreviousAddress[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isLoadingAll, setIsLoadingAll] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [activeTab, setActiveTab] = useState<AddressUsageTab>('used');
  const [usedAddressEstimate] = useState(() =>
    countReceivingAddresses(
      assets.filter(a => a.isLiquidNetwork() === asset.isLiquidNetwork()).flatMap(getTransactions),
    ),
  );

  const tabOptions: AquaSegmentedControlOption<AddressUsageTab>[] = [
    { value: 'used', label: t('used') },
    { value: 'unused', label: t('unused') },
  ];

  // Guard against stale async updates when the effect re-runs (e.g. network switch or refresh).
  const loadIdRef = useRef(0);

  const runFullLoad = useCallback(
    async (loadId: number) => {
      if (!network) return;

      let pointer: number | undefined = undefined;

      try {
        // Resolve the segwit subaccount once for the whole loop. Without this,
        // NetworkService.getPreviousAddresses re-resolves it on every page and
        // (on Liquid, which has no p2wpkh subaccount) emits a warn each call.
        const subaccount = await network.getSegwitSubaccountPointer();
        if (loadIdRef.current !== loadId) return;

        do {
          const result = await network.getPreviousAddresses(subaccount, pointer);
          if (loadIdRef.current !== loadId) return;

          const { used, unused } = splitByUsage(result.list ?? []);
          if (used.length > 0) setUsedAddresses(prev => prev.concat(used));
          if (unused.length > 0) setUnusedAddresses(prev => prev.concat(unused));

          pointer = result.last_pointer;
        } while (pointer !== undefined && pointer !== 0);
      } catch (err) {
        if (loadIdRef.current !== loadId) return;
        logger.error(LOG_TAG, 'Load failed', err);
      } finally {
        if (loadIdRef.current === loadId) {
          setIsInitialLoading(false);
          setIsLoadingAll(false);
          setIsRefreshing(false);
        }
      }
    },
    [network],
  );

  useEffect(() => {
    if (!network) return;

    const loadId = ++loadIdRef.current;
    setIsInitialLoading(true);
    setIsLoadingAll(true);
    setUsedAddresses([]);
    setUnusedAddresses([]);
    setVisibleCount(PAGE_SIZE);

    runFullLoad(loadId);

    // Bump the ref on unmount so any in-flight pagination loop sees a stale
    // loadId and stops calling setState after the component is gone.
    return () => {
      loadIdRef.current++;
    };
  }, [network, runFullLoad]);

  const refresh = useCallback(async () => {
    if (!network) return;

    // Keep the list mounted so the refresh animation can finish.
    setIsRefreshing(true);
    setIsLoadingAll(true);
    const loadId = ++loadIdRef.current;
    setUsedAddresses([]);
    setUnusedAddresses([]);
    setVisibleCount(PAGE_SIZE);
    // Keep searchQuery — refresh shouldn't wipe user input.

    await runFullLoad(loadId);
  }, [network, runFullLoad]);

  const handleSearchChange = (query: string) => {
    setSearchQuery(query);
    setVisibleCount(PAGE_SIZE);
  };

  const activeList = activeTab === 'used' ? usedAddresses : unusedAddresses;
  const filtered = useMemo(() => filterByQuery(activeList, searchQuery), [activeList, searchQuery]);
  const visible = filtered.slice(0, visibleCount);
  const skeletonRows =
    activeTab === 'used'
      ? Math.min(Math.max(usedAddressEstimate, 1), SKELETON_ROWS)
      : SKELETON_ROWS;
  const hasMoreRows = filtered.length > visibleCount;

  const handleTabChange = (tab: AddressUsageTab) => {
    setActiveTab(tab);
    setVisibleCount(PAGE_SIZE);
  };

  const handleCopy = useCallback(
    (value: string) => {
      Clipboard.setString(value);
      showToast(t('addressListCopiedToast'));
    },
    [showToast, t],
  );

  const renderItem = useCallback(
    ({ item, index }: { item: GdkPreviousAddress; index: number }) => (
      <AddressRow
        address={item}
        onCopy={handleCopy}
        isFirst={index === 0}
        isLast={index === visible.length - 1}
      />
    ),
    [handleCopy, visible.length],
  );

  const keyExtractor = useCallback(
    (item: GdkPreviousAddress) => `${item.pointer}-${item.address}`,
    [],
  );

  // Footer spinner shows while the GDK loop is still streaming pages in the
  // background, so users see rows continue to arrive after first paint.
  const renderFooter = useCallback(() => {
    if (!isLoadingAll || (isRefreshing && visible.length === 0)) return null;
    return (
      <View style={styles.footerContainer}>
        <ActivityIndicator size="small" color={theme.colors.accentBrand} />
      </View>
    );
  }, [isLoadingAll, isRefreshing, visible.length, theme.colors.accentBrand]);

  const handleEndReached = useCallback(() => {
    if (!hasMoreRows) return;
    setVisibleCount(prev => prev + PAGE_SIZE);
  }, [hasMoreRows]);

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['right', 'bottom', 'left']}
    >
      <AquaTopAppBar
        title={t('addresses')}
        showBackButton
        onBackPressed={() => navigation.goBack()}
      />

      <View style={styles.content}>
        <AquaSegmentedControl
          options={tabOptions}
          selected={activeTab}
          onChange={handleTabChange}
          style={styles.tabBar}
        />

        <AquaSearchField onChanged={handleSearchChange} debounceTime={300} />

        {isInitialLoading ? (
          <View style={[styles.list, styles.skeletonArea]}>
            <LoadingState rows={skeletonRows} addressLines={addressLines} />
          </View>
        ) : (
          <AquaRefreshFlatList
            indicatorOffset={LIST_TOP_INSET / 2}
            data={visible}
            renderItem={renderItem}
            keyExtractor={keyExtractor}
            onEndReached={handleEndReached}
            onEndReachedThreshold={0.5}
            ListFooterComponent={renderFooter}
            ListEmptyComponent={
              isRefreshing ? (
                <LoadingState rows={skeletonRows} addressLines={addressLines} />
              ) : (
                <EmptyListState
                  icon={<AquaIcon.pending size={24} color={theme.colors.textTertiary} />}
                  title={t('noAddressesFound')}
                  subtitle={t('addressListEmptySubtitle')}
                  paddingTop={86.5}
                />
              )
            }
            refreshing={isRefreshing}
            onRefresh={refresh}
            contentContainerStyle={[styles.list, visible.length === 0 && styles.listContent]}
            ItemSeparatorComponent={ItemSeparator}
            showsVerticalScrollIndicator={false}
          />
        )}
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
    paddingHorizontal: 16,
    paddingTop: 16,
  },
  tabBar: {
    marginBottom: 24,
  },
  list: {
    paddingTop: LIST_TOP_INSET,
  },
  skeletonArea: {
    flex: 1,
    overflow: 'hidden',
  },
  listContent: {
    flexGrow: 1,
  },
  listCard: {
    borderRadius: 8,
    overflow: 'hidden',
  },
  firstRow: {
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
  },
  lastRow: {
    borderBottomLeftRadius: 8,
    borderBottomRightRadius: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    gap: 16,
  },
  txBadge: {
    minWidth: 40,
    height: 40,
    paddingHorizontal: 4,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addressContainer: {
    flex: 1,
  },
  footerContainer: {
    paddingVertical: 16,
    alignItems: 'center',
  },
});
