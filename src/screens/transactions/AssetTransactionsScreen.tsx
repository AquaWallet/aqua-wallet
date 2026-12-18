import React, { useCallback, useEffect, useState, useMemo } from 'react';
import { View, StyleSheet, type ListRenderItem } from 'react-native';
import Animated, {
  LinearTransition,
  FadeIn,
  Easing,
  useSharedValue,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { RootStackParamList } from '../../navigation/types';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';
import {
  AquaText,
  AquaAccountBalance,
  AquaTransactionItem,
  AquaTransactionItemBaseProps,
  AquaIcon,
  AquaTopAppBar,
  AQUA_TOP_APP_BAR_CONTENT_TOP,
  useAquaTopAppBarHeight,
  EmptyListState,
  EmptyBalanceCtaCarousel,
  AquaRefreshFlatList,
  AquaOverflowMenu,
  AquaSubScreenNavBar,
  useNavBarContentInset,
  type AquaOverflowMenuItem,
  type AquaSubScreenNavBarItemConfig,
} from '../../components';
import {
  useWallet,
  useBalance,
  useApp,
  useTransactions,
  useUtils,
  useExchangeRate,
  useTranslation,
  useWalletSettings,
  useSwap,
  useAppSettings,
  isHiddenSwapAsset,
  isSwapAssetVisible,
  Asset,
} from '../../services';
import { logger } from '../../utils/logger';
import { TransactionType, type Transaction } from '../../services/transactions/types';
import { Routes } from '../../navigation/types';
import { useAppNavigation, HomeTab } from '../../navigation';
import { useTransactionRowAnimations } from './useTransactionRowAnimations';
import { GAP_KEY, isGap, type ListEntry } from './transactionRows';
import { useEmptyBalanceCta } from './useEmptyBalanceCta';

const LOG_TAG = 'AssetTransactions';

// When a confirmed row finally regroups (after its in-row content transition —
// see useTransactionRowAnimations), LinearTransition slides it into the
// confirmed group and collapses the 16px gap with the house ease-out curve.
// Also animates the make-room slide when a new pending row inserts.
const REFLOW_TRANSITION = LinearTransition.duration(450).easing(Easing.out(Easing.cubic));

// Entry for genuinely-new rows: the row fades in while LinearTransition slides
// the neighbours apart to make room, so nothing pops into place.
const ROW_ENTERING = FadeIn.duration(450).easing(Easing.out(Easing.cubic));

interface TransactionRowProps {
  transaction: Transaction;
  onTap: (tx: Transaction) => void;
  isFirst: boolean;
  isLast: boolean;
}

const TransactionRow = React.memo<TransactionRowProps>(
  ({ transaction, onTap, isFirst, isLast }) => {
    // Sign is baked into amountCompactFormatted/fiatAmount by useTransactions
    const amountCrypto = transaction.amountCompactFormatted;
    const amountFiat = transaction.fiatAmount || '';

    const handleTap = () => onTap(transaction);

    const rowStyle =
      isFirst && isLast
        ? styles.rowOnly
        : isFirst
        ? styles.rowFirst
        : isLast
        ? styles.rowLast
        : undefined;

    const baseProps: AquaTransactionItemBaseProps = {
      timestamp: transaction.timestamp,
      amountCrypto,
      amountFiat,
      isPending: transaction.isPending,
      isFailed: transaction.isFailed,
      iconAsset: transaction.swapIconAsset,
      onTap: handleTap,
      style: rowStyle,
    };

    switch (transaction.type) {
      case TransactionType.SEND:
        return AquaTransactionItem.send({
          ...baseProps,
          dcFundedAddress: transaction.dcFundedAddress,
          isTopUp: transaction.isTopUp,
        });
      case TransactionType.RECEIVE:
        return transaction.isRefund
          ? AquaTransactionItem.refund(baseProps)
          : AquaTransactionItem.receive({ ...baseProps, isChipSweep: transaction.isChipSweep });
      // SWAP and PEG share the same row rendering (provider-prefixed swap item).
      case TransactionType.SWAP:
      case TransactionType.PEG:
        return AquaTransactionItem.swap({
          ...baseProps,
          fromAssetTicker: transaction.fromAssetTicker || '',
          toAssetTicker: transaction.toAssetTicker || '',
        });
      case TransactionType.FEE:
        return AquaTransactionItem.fee({
          ...baseProps,
          feeForAssetTicker: transaction.feeForAsset?.ticker,
        });
      case TransactionType.REDEPOSIT:
        return AquaTransactionItem.redeposit(baseProps);
      default:
        logger.warn(LOG_TAG, 'Unknown transaction type', transaction.type);
        return AquaTransactionItem.receive(baseProps);
    }
  },
);
TransactionRow.displayName = 'TransactionRow';

// Pending transactions render inside FlatList's ListHeaderComponent (not as list
// data) so they always sit above confirmed transactions regardless of sort order.
// Only confirmedTransactions are virtualized as FlatList items; row corner-rounding
// (isFirst/isLast) is computed independently for each of the two lists.
export const AssetTransactionsScreen: React.FC = () => {
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.ASSET_TRANSACTIONS>>();
  const { assetId } = route.params;
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const [refreshing, setRefreshing] = useState(false);
  const [balanceCardHeight, setBalanceCardHeight] = useState(0);
  const scrollOffset = useSharedValue(0);
  const contentTop = useAquaTopAppBarHeight() + AQUA_TOP_APP_BAR_CONTENT_TOP;
  const navBarContentInset = useNavBarContentInset();

  const asset: Asset = Asset.fromId(assetId);
  const { t } = useTranslation();
  const assetName = asset.getHomeDisplayName();
  const { refetch } = useWallet();
  const balance = useBalance(asset);
  const { getCurrentBlockHeight, currentWallet } = useApp();
  const { balanceVisibility } = useWalletSettings(currentWallet?.id ?? '');
  const { format, units } = useUtils();
  const { rate, satoshiToFiat } = useExchangeRate();

  const currentBlockHeight = getCurrentBlockHeight(asset);
  const { pendingTransactions, confirmedTransactions } = useTransactions(asset, currentBlockHeight);

  const { cryptoAmount, fiatAmountFormatted } = React.useMemo(() => {
    const cryptoAmount = format.crypto(balance, asset);

    let fiatAmountFormatted: string | undefined;
    if (rate && asset.isBtcLike()) {
      const fiatAmount = satoshiToFiat(balance);
      fiatAmountFormatted = format.fiat(fiatAmount);
    }

    return { cryptoAmount, fiatAmountFormatted };
  }, [asset, balance, format, satoshiToFiat, rate]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refetch();
    } catch (error) {
      logger.error(LOG_TAG, 'Error refreshing transactions', error);
    } finally {
      setRefreshing(false);
    }
  }, [refetch]);

  const handleTransactionTap = useCallback(
    (transaction: Transaction) => {
      logger.log(LOG_TAG, `Transaction tapped: ${transaction.id}`);
      navigation.navigate(Routes.ASSET_TRANSACTION_DETAILS, { transaction });
    },
    [navigation],
  );

  // Key by tx.id so a transaction keeps the same identity (stays mounted) when
  // it transitions pending → confirmed — eliminating the cross-parent remount
  // that caused the flicker. Must stay keyed on tx.id: the ghost → real tx
  // reconciliation in useGhostSwapTransactions relies on this identity.
  const keyExtractor = useCallback(
    (entry: ListEntry) => (isGap(entry) ? GAP_KEY : entry.tx.id),
    [],
  );

  // Unified pending + confirmed list model + the ids that should animate in.
  const { rows, newIds } = useTransactionRowAnimations(pendingTransactions, confirmedTransactions);

  const renderItem = useCallback<ListRenderItem<ListEntry>>(
    ({ item }) => {
      if (isGap(item)) {
        return <View style={styles.spacerPendingGap} />;
      }
      // 1px divider between siblings within a group — outside the entering
      // wrapper so only the card itself fades in.
      return (
        <>
          {!item.isFirstInGroup && (
            <View style={[styles.divider, { backgroundColor: theme.colors.surfaceBackground }]} />
          )}
          <Animated.View entering={newIds.has(item.tx.id) ? ROW_ENTERING : undefined}>
            <TransactionRow
              transaction={item.tx}
              onTap={handleTransactionTap}
              isFirst={item.isFirstInGroup}
              isLast={item.isLastInGroup}
            />
          </Animated.View>
        </>
      );
    },
    [theme.colors.surfaceBackground, newIds, handleTransactionTap],
  );

  const handleReceive = () => {
    if (asset.isLBTC() || asset.isAnyUsdt()) {
      navigation.navigate(Routes.RECEIVE_MENU, { filterAssetId: assetId });
    } else {
      navigation.navigate(Routes.RECEIVE_ASSET, { assetId });
    }
  };

  const handleSend = () => {
    navigation.navigate(Routes.SEND_ASSET, { assetId });
  };

  const handleSwap = () => {
    navigation.navigate(Routes.HOME, { openTab: HomeTab.SWAP, swapDeliverAssetId: assetId });
  };

  const handleScan = () => {
    logger.log(LOG_TAG, 'Scan pressed');
    navigation.navigate(Routes.QR_SCANNER, { assetId, source: 'home' });
  };

  const { sideSwapAssetIds, loadSideSwapAssets } = useSwap();
  const { assetPreferences } = useAppSettings();
  const isSwapVisible = isSwapAssetVisible(asset, assetPreferences, sideSwapAssetIds);
  // Only registry-gated assets (DePix/EURx) need SideSwap's list, which opens its connection.
  const needsSideSwapRegistry =
    sideSwapAssetIds === null &&
    !isHiddenSwapAsset(asset.id) &&
    !isSwapAssetVisible(asset, assetPreferences, null);
  useEffect(() => {
    if (needsSideSwapRegistry) loadSideSwapAssets();
  }, [needsSideSwapRegistry, loadSideSwapAssets]);

  const navBarItems: AquaSubScreenNavBarItemConfig[] = [
    {
      label: t('receive'),
      icon: (color, size) => AquaIcon.arrowDownLeft({ color, size }),
      onTap: handleReceive,
    },
    {
      label: t('send'),
      icon: (color, size) => AquaIcon.arrowUpRight({ color, size }),
      onTap: handleSend,
    },
    ...(isSwapVisible
      ? [
          {
            label: t('swap'),
            icon: (color: string, size: number) => AquaIcon.swapDirection({ color, size }),
            onTap: handleSwap,
          },
        ]
      : []),
    { label: t('scan'), icon: (color, size) => AquaIcon.scan({ color, size }), onTap: handleScan },
  ];

  const showSwapOrdersMenuItem =
    asset.isBTC() || asset.isLBTC() || asset.isUsdtLiquid() || asset.isLightning();

  const menuItems: AquaOverflowMenuItem[] = [
    {
      key: 'addresses',
      label: t('addresses'),
      icon: <AquaIcon.wallet size={20} color={theme.colors.textPrimary} />,
      onPress: () => navigation.navigate(Routes.ADDRESS_LIST, { assetId }),
    },
    ...(showSwapOrdersMenuItem
      ? [
          {
            key: 'swapOrders',
            label: t('swapOrders'),
            icon: <AquaIcon.swap size={20} color={theme.colors.textPrimary} />,
            onPress: () => navigation.navigate(Routes.SWAP_ORDERS),
          },
        ]
      : []),
  ];

  const hasAnyTransactions = pendingTransactions.length > 0 || confirmedTransactions.length > 0;

  const balanceCard = (
    <AquaAccountBalance
      asset={asset}
      title={t('balance')}
      amount={cryptoAmount}
      ticker={units.getAssetUnitLabel(asset)}
      fiatAmount={fiatAmountFormatted}
      isBalanceVisible={balanceVisibility === 'visible'}
    />
  );

  // Keep the heading inside the list so it scrolls with the transactions section.
  const listHeader = useMemo(
    () =>
      hasAnyTransactions ? (
        <>
          <View style={styles.balanceSectionGap} />
          <AquaText.body1SemiBold text={t('transactionsHeading')} />
          <View style={{ height: spacing.m1 }} />
        </>
      ) : null,
    [hasAnyTransactions, t],
  );

  const emptyCta = useEmptyBalanceCta(asset, balance, hasAnyTransactions);

  const listEmpty = hasAnyTransactions ? null : (
    <EmptyListState
      icon={<AquaIcon.pending size={24} color={theme.colors.textTertiary} />}
      title={t('assetTransactionsEmptyTitle')}
      subtitle={t('assetTransactionsEmptySubtitle', { assetName })}
    />
  );

  return (
    <SafeAreaView
      edges={['left', 'right']}
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
    >
      {emptyCta.showCarousel ? (
        <>
          <View style={[styles.balanceHeader, { paddingTop: contentTop }]}>{balanceCard}</View>
          <EmptyBalanceCtaCarousel
            asset={asset}
            onAction={emptyCta.onAction}
            conditions={emptyCta.conditions}
            style={{ ...styles.emptyCtaFill, marginBottom: navBarContentInset }}
          />
        </>
      ) : (
        <AquaRefreshFlatList
          style={styles.scrollView}
          contentContainerStyle={[styles.scrollContent, { paddingTop: contentTop }]}
          data={rows}
          renderItem={renderItem}
          keyExtractor={keyExtractor}
          itemLayoutAnimation={REFLOW_TRANSITION}
          ListHeaderAboveRefreshGap={
            <View onLayout={event => setBalanceCardHeight(event.nativeEvent.layout.height)}>
              {balanceCard}
            </View>
          }
          ListHeaderComponent={listHeader ?? undefined}
          scrollOffsetOutput={scrollOffset}
          ListEmptyComponent={listEmpty ?? undefined}
          ListFooterComponent={<View style={{ height: navBarContentInset }} />}
          showsVerticalScrollIndicator={false}
          removeClippedSubviews={false}
          maintainVisibleContentPosition={MAINTAIN_VISIBLE_CONTENT_POSITION}
          refreshing={refreshing}
          onRefresh={handleRefresh}
          indicatorTop={contentTop + balanceCardHeight}
          indicatorOffset={hasAnyTransactions ? spacing.m2 / 2 : 0}
        />
      )}

      <AquaTopAppBar
        title={assetName}
        onBackPressed={() => navigation.goBack()}
        blurBackground
        scrollOffset={scrollOffset}
        style={styles.appBar}
        actions={[<AquaOverflowMenu key="menu" items={menuItems} />]}
      />

      <AquaSubScreenNavBar items={navBarItems} />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
  },
  balanceHeader: {
    paddingHorizontal: 16,
  },
  appBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  balanceSectionGap: {
    height: spacing.m2,
  },
  divider: {
    height: 1,
    width: '100%',
  },
  emptyCtaFill: { flex: 1, paddingHorizontal: 16, marginTop: spacing.m2 },
  spacerPendingGap: { height: 16 },
  rowOnly: {
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
    borderBottomLeftRadius: 8,
    borderBottomRightRadius: 8,
  },
  rowFirst: {
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
  },
  rowLast: {
    borderBottomLeftRadius: 8,
    borderBottomRightRadius: 8,
  },
});

// Anchor the viewport to the top item so prepending a new pending row does not
// jump the scroll position.
const MAINTAIN_VISIBLE_CONTENT_POSITION = { minIndexForVisible: 0 };
