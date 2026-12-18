import React, { useEffect, useCallback, useState } from 'react';
import { RefreshControl, View, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AquaTopAppBar,
  AquaButton,
  AquaRefreshFlatList,
  AquaTransactionItem,
  EmptyListState,
  AquaIcon,
  AquaText,
  AquaDivider,
} from '../../components';
import { DepixHeroCard } from './DepixHeroCard';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';
import { useAppNavigation, Routes } from '../../navigation';
import { useDepix } from '../../services/depix';
import { useUtils, useTranslation } from '../../services';
import { CurrencyCode } from '../../services/utils/types';
import {
  getDepositStatusLabel,
  isDepositPendingUserAction,
  isDepositPendingProviderAction,
} from '../../services/depix/types';
import type { EulenDeposit, EulenDepositStatus } from '../../services/depix/types';

const FAILED_STATUSES = new Set<EulenDepositStatus>(['canceled', 'error', 'expired', 'refunded']);

const LIST_TOP_INSET = 16;

export const DepixDepositsListScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { format } = useUtils();
  const { t } = useTranslation();
  const {
    deposits,
    isLoadingDeposits,
    depositError,
    pendingDeposit,
    hasDepositPendingProviderAction,
    refreshDeposits,
  } = useDepix();

  const [isPullRefreshing, setIsPullRefreshing] = useState(false);

  useEffect(() => {
    refreshDeposits();
  }, [refreshDeposits]);

  const isProgrammaticRefreshing = isLoadingDeposits && !isPullRefreshing;

  const handlePullRefresh = useCallback(async () => {
    setIsPullRefreshing(true);
    try {
      await refreshDeposits();
    } finally {
      setIsPullRefreshing(false);
    }
  }, [refreshDeposits]);

  const handleCta = useCallback(() => {
    if (pendingDeposit) {
      if (!pendingDeposit.qrCopyPaste) {
        // Payload missing — shouldn't happen for a valid pending deposit,
        // but guard anyway. Amount entry will create a fresh one.
        navigation.navigate(Routes.DEPIX_AMOUNT_ENTRY);
        return;
      }
      navigation.navigate(Routes.DEPIX_QR, {
        qrCopyPaste: pendingDeposit.qrCopyPaste,
        depositId: pendingDeposit.depositId,
        amountBrlCents: pendingDeposit.amountBrlCents,
      });
    } else {
      navigation.navigate(Routes.DEPIX_AMOUNT_ENTRY);
    }
  }, [navigation, pendingDeposit]);

  const ctaLabel = hasDepositPendingProviderAction
    ? t('depixDepositUnderReview')
    : pendingDeposit
    ? t('depixContinuePendingDeposit')
    : t('depixGetDepixTitle');

  const renderItem = useCallback(
    ({ item }: { item: EulenDeposit }) =>
      AquaTransactionItem.receive({
        timestamp: new Date(item.created).getTime(),
        amountCrypto: format.fiat(item.amountBrlCents / 100, CurrencyCode.BRL),
        amountFiat: getDepositStatusLabel(item.status),
        isPending:
          isDepositPendingUserAction(item.status) || isDepositPendingProviderAction(item.status),
        isFailed: FAILED_STATUSES.has(item.status),
      }),
    [format],
  );

  const keyExtractor = useCallback((item: EulenDeposit) => String(item.depositId), []);

  const listHeader = (
    <>
      <View style={{ height: LIST_TOP_INSET }} />
      <DepixHeroCard />
      <View style={{ height: 24 }} />
      <AquaText.subtitleSemiBold text="DePix" color={theme.colors.textPrimary} textAlign="center" />
      <View style={{ height: 8 }} />
      <AquaText.body1
        textAlign="center"
        text={t('depixListSubtitle')}
        color={theme.colors.textSecondary}
      />
      <View style={{ height: 24 }} />
      <AquaButton.primary
        text={ctaLabel}
        onPress={handleCta}
        disabled={hasDepositPendingProviderAction}
      />
      <AquaDivider height={1} style={{ marginVertical: 24 }} />
      <AquaText.subtitleSemiBold text={t('transactionsHeading')} color={theme.colors.textPrimary} />
      <View style={{ height: 16 }} />
    </>
  );

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['right', 'bottom', 'left']}
    >
      <AquaTopAppBar
        title={t('depixGetDepixTitle')}
        showBackButton
        onBackPressed={() => navigation.goBack()}
      />
      <AquaRefreshFlatList
        data={deposits}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        onRefresh={handlePullRefresh}
        refreshing={isPullRefreshing}
        refreshEnabled={!isProgrammaticRefreshing}
        indicatorOffset={LIST_TOP_INSET / 2}
        refreshControl={<RefreshControl enabled={false} refreshing={isProgrammaticRefreshing} />}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={
          !isLoadingDeposits ? (
            depositError !== null ? (
              <EmptyListState
                icon={<AquaIcon.warning size={24} color={theme.colors.accentDanger} />}
                title={t('depixFailedToLoadDeposits')}
                subtitle={t('depixPullDownToTryAgain')}
              />
            ) : (
              <EmptyListState
                icon={<AquaIcon.marketplace size={24} color={theme.colors.textTertiary} />}
                title={t('depixNoDepositsYet')}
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
    paddingBottom: spacing.m2,
  },
});
