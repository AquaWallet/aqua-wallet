import React, { useMemo, useState, useCallback } from 'react';
import { View, StyleSheet, Platform } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';
import { surfaceShadow } from '../../theme/shadow';
import { AquaWalletHeader } from '../../components/WalletHeader';
import { AquaText } from '../../components/Text/AquaText';
import { AquaAccountItem } from '../../components/AccountItem/AquaAccountItem';
import {
  AQUA_HEADER_TRAILING_INSET,
  AquaRefreshScrollView,
  AquaSkeleton,
  PriceChartModal,
  type ChartOriginRect,
} from '../../components';
import {
  useBitcoinPrice,
  useLastRefreshAtFor,
  PriceTimeframe,
  useWallet,
  Asset,
  AssetId,
  useUtils,
  useTranslation,
  useAssetVisibility,
  sortByWalletOrder,
} from '../../services';
import { logger } from '../../utils/logger';
import { useAppNavigation, Routes } from '../../navigation';
import { useNavBarContentInset } from '../../components/BottomNavBar/BottomNavBar';
import { HomeRefreshBar } from './HomeRefreshBar';

// Figma's Main Content insets its top by 8.
const CONTENT_INSET_TOP = Platform.select({ ios: spacing.s, default: spacing.m2 });

const CONTENT_PADDING_TOP = CONTENT_INSET_TOP + AQUA_HEADER_TRAILING_INSET;

const INDICATOR_OFFSET = CONTENT_PADDING_TOP / 2;

const LOG_TAG = 'WalletTab';

const FIAT_BALANCE_PENDING = '--';

// Mirrors AquaAccountItem's layout (40px icon + two stacked text lines) so the shimmer
// placeholder doesn't jump when it swaps for the real row.
const AccountItemSkeletonRow: React.FC = () => (
  <View style={styles.skeletonRow}>
    <AquaSkeleton.Circle size={40} />
    <View style={{ width: spacing.m1 }} />
    <View style={styles.skeletonInfo}>
      <View style={styles.skeletonLine}>
        <AquaSkeleton.Text width={90} height={16} />
        <AquaSkeleton.Text width={60} height={16} />
      </View>
      <View style={{ height: spacing.xs }} />
      <View style={styles.skeletonLine}>
        <AquaSkeleton.Text width={50} height={14} />
        <AquaSkeleton.Text width={70} height={14} />
      </View>
    </View>
  </View>
);

export interface WalletTabProps {
  contentInsetTop: number;
  isBalanceVisible?: boolean;
  isAutoRefreshing?: boolean;
}

export const WalletTab: React.FC<WalletTabProps> = ({
  contentInsetTop,
  isBalanceVisible = true,
  isAutoRefreshing = false,
}) => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const navBarContentInset = useNavBarContentInset();
  const [refreshing, setRefreshing] = useState(false);
  const [selectedTimeframe, setSelectedTimeframe] = useState<PriceTimeframe>(PriceTimeframe.DAY);
  const [showFullChart, setShowFullChart] = useState(false);
  // Rect the modal morphs out of; null = plain fade.
  const [chartOriginRect, setChartOriginRect] = useState<ChartOriginRect | null>(null);
  const { format, units } = useUtils();
  const { isVisible, compareOrder } = useAssetVisibility();
  const { t } = useTranslation();

  // Inline chart is always 24h; `selectedTimeframe` only seeds the modal's pill.
  const {
    currentPrice,
    priceHistory,
    isPriceStale,
    refresh: refreshPrice,
  } = useBitcoinPrice(PriceTimeframe.DAY);
  const priceLastRefreshAt = useLastRefreshAtFor(PriceTimeframe.DAY);

  const { assets, refetch: refetchWallet, getBalance, isLoading, fiatValuation } = useWallet();

  const priceChartData = priceHistory || undefined;

  // The same valuation as the header, not the price card's Ankara spot: one rate for both.
  const resolveFiatBalance = useCallback(
    (asset: Asset): string | undefined => {
      if (!asset.hasFiatRate()) return undefined;
      if (!fiatValuation) return FIAT_BALANCE_PENDING;
      const value = fiatValuation.byAsset.get(asset.id);
      if (value === undefined) return FIAT_BALANCE_PENDING;
      return format.fiat(value, fiatValuation.currency);
    },
    [fiatValuation, format],
  );

  const accountsData = useMemo(() => {
    const visibleAssets = assets.filter(asset => asset.isBTC() || isVisible(asset));

    return sortByWalletOrder(visibleAssets, compareOrder).map(asset => {
      const balance = getBalance(asset)?.displayBalance ?? 0;
      const formattedBalance = format.crypto(balance, asset, undefined, {
        compactStablecoin: true,
      });

      return {
        asset,
        formattedBalance,
        formattedFiatBalance: resolveFiatBalance(asset),
      };
    });
  }, [assets, getBalance, format, resolveFiatBalance, isVisible, compareOrder]);

  const handleSend = () => {
    navigation.navigate(Routes.SEND_MENU);
  };

  const handleReceive = () => {
    navigation.navigate(Routes.RECEIVE_MENU);
  };

  const handleScan = () => {
    logger.log(LOG_TAG, 'Scan pressed - navigating to QR scanner');
    navigation.navigate(Routes.QR_SCANNER, { source: 'home' });
  };

  const handleAssetTap = (assetId: AssetId) => {
    logger.log(LOG_TAG, `Asset tapped: ${assetId}`);
    navigation.navigate(Routes.ASSET_TRANSACTIONS, { assetId });
  };

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      logger.log(LOG_TAG, 'Refreshing wallet data...');

      await Promise.all([refetchWallet(), refreshPrice()]);

      logger.log(LOG_TAG, 'Wallet data refreshed successfully');
    } catch (error) {
      logger.error(LOG_TAG, 'Error refreshing wallet data', error);
    } finally {
      setRefreshing(false);
    }
  }, [refetchWallet, refreshPrice]);

  return (
    <View style={styles.container}>
      <AquaRefreshScrollView
        style={styles.container}
        contentContainerStyle={[
          styles.contentContainer,
          { paddingTop: contentInsetTop + CONTENT_PADDING_TOP },
        ]}
        showsVerticalScrollIndicator={false}
        refreshing={refreshing}
        onRefresh={handleRefresh}
        indicatorTop={contentInsetTop}
        indicatorOffset={INDICATOR_OFFSET}
      >
        <AquaWalletHeader
          currencySymbol={currentPrice?.symbol}
          priceAmount={currentPrice?.priceFormatted}
          isSymbolLeading={currentPrice?.isSymbolLeading}
          priceChartData={priceChartData}
          isPriceStale={isPriceStale}
          priceLastRefreshAt={priceLastRefreshAt}
          showChart={true}
          onSend={handleSend}
          onReceive={handleReceive}
          onScan={handleScan}
          onExpand={rect => {
            setChartOriginRect(rect ?? null);
            setShowFullChart(true);
          }}
        />

        <PriceChartModal
          visible={showFullChart}
          onClose={() => setShowFullChart(false)}
          currentPrice={currentPrice}
          selectedTimeframe={selectedTimeframe}
          onTimeframeChange={setSelectedTimeframe}
          originRect={chartOriginRect}
        />

        <View style={{ height: spacing.m2 }} />

        <AquaText.body1SemiBold text={t('walletTabAccounts')} />
        <View style={{ height: spacing.m1 }} />

        {isLoading ? (
          <AquaSkeleton.Group>
            <View
              style={[styles.assetListContainer, { backgroundColor: theme.colors.surfacePrimary }]}
            >
              <AccountItemSkeletonRow />
              <View style={[styles.divider, { backgroundColor: theme.colors.surfaceBackground }]} />
              <AccountItemSkeletonRow />
              <View style={[styles.divider, { backgroundColor: theme.colors.surfaceBackground }]} />
              <AccountItemSkeletonRow />
            </View>
          </AquaSkeleton.Group>
        ) : (
          accountsData.length > 0 && (
            <View
              style={[styles.assetListContainer, { backgroundColor: theme.colors.surfacePrimary }]}
            >
              {accountsData.map((data, index) => (
                <React.Fragment key={data.asset.id}>
                  <AquaAccountItem
                    asset={data.asset}
                    assetName={data.asset.getHomeDisplayName()}
                    ticker={units.getAssetUnitLabel(data.asset)}
                    formattedBalance={data.formattedBalance}
                    formattedFiatBalance={data.formattedFiatBalance}
                    onTap={() => handleAssetTap(data.asset.id)}
                    showBalance={isBalanceVisible}
                  />
                  {index < accountsData.length - 1 && (
                    <View
                      style={[styles.divider, { backgroundColor: theme.colors.surfaceBackground }]}
                    />
                  )}
                </React.Fragment>
              ))}
            </View>
          )
        )}

        <View style={{ height: navBarContentInset }} />
      </AquaRefreshScrollView>
      <HomeRefreshBar
        active={isAutoRefreshing && !refreshing && !isLoading}
        interrupted={refreshing}
        style={[styles.refreshBar, { top: contentInsetTop + spacing.s }]}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  contentContainer: {
    paddingHorizontal: spacing.m1,
  },
  refreshBar: {
    position: 'absolute',
    left: spacing.m1,
    right: spacing.m1,
  },
  assetListContainer: {
    borderRadius: 8,
    overflow: 'hidden',
    ...surfaceShadow,
  },
  divider: {
    height: 1,
    width: '100%',
  },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.m1,
    minHeight: 72,
  },
  skeletonInfo: {
    flex: 1,
    justifyContent: 'center',
  },
  skeletonLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
});
