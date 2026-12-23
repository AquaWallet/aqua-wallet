import React, { useCallback, useState } from 'react';
import { RefreshControl, View, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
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
import { useErrorMessage, useUtils, useTranslation } from '../../services';
import { CurrencyCode } from '../../services/utils/types';
import {
  getDepositStatusLabel,
  isDepositFailed,
  isDepositPendingProviderAction,
  isDepositPendingUserAction,
} from '../../services/depix/types';
import type { EulenDeposit } from '../../services/depix/types';

const LIST_TOP_INSET = 16;

export const DepixDepositsListScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { format } = useUtils();
  const { formatError } = useErrorMessage();
  const { t } = useTranslation();
  const {
    deposits,
    isLoadingDeposits,
    depositError,
    pendingDeposit,
    isPendingDeposit,
    lockedDeposit,
    beginPendingDeposit,
    account,
    identityConflict,
    refreshAccount,
    refreshDeposits,
  } = useDepix();

  const [isPullRefreshing, setIsPullRefreshing] = useState(false);
  const [depositsChecked, setDepositsChecked] = useState(false);

  const load = useCallback(async () => {
    const next = await refreshAccount();
    if (next === 'verified') await refreshDeposits();
  }, [refreshAccount, refreshDeposits]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void (async () => {
        await load();
        if (active) setDepositsChecked(true);
      })();
      return () => {
        active = false;
      };
    }, [load]),
  );

  const isProgrammaticRefreshing = isLoadingDeposits && !isPullRefreshing;

  const handlePullRefresh = useCallback(async () => {
    setIsPullRefreshing(true);
    try {
      await load();
    } finally {
      setIsPullRefreshing(false);
    }
  }, [load]);

  const openDeposit = useCallback(
    (deposit: EulenDeposit) => {
      if (!isDepositPendingUserAction(deposit.status)) return;
      navigation.navigate(Routes.DEPIX_QR, {
        depositId: deposit.depositId,
        qrCopyPaste: deposit.qrCopyPaste,
        amountBrlCents: deposit.amountBrlCents,
        status: deposit.status,
      });
    },
    [navigation],
  );

  const depositsBlocked = account.status === 'verified' && account.limits.isBlocked;
  const waitingForDeposits =
    account.status === 'verified' && !isPendingDeposit && !depositsChecked && depositError === null;

  const handleCta = useCallback(() => {
    if (account.status === 'unavailable') {
      void load();
      return;
    }
    if (account.status !== 'verified') {
      navigation.navigate(Routes.DEPIX_KYC);
      return;
    }
    if (isPendingDeposit) {
      const target =
        lockedDeposit ??
        (pendingDeposit
          ? {
              depositId: pendingDeposit.depositId,
              qrCopyPaste: pendingDeposit.qrCopyPaste,
              amountBrlCents: pendingDeposit.amountBrlCents,
            }
          : null);
      if (!target) {
        void load();
        return;
      }
      navigation.navigate(Routes.DEPIX_QR, {
        depositId: target.depositId,
        qrCopyPaste: target.qrCopyPaste,
        amountBrlCents: target.amountBrlCents,
        status:
          pendingDeposit && pendingDeposit.depositId === target.depositId
            ? pendingDeposit.status
            : 'pending',
      });
      return;
    }
    if (depositError) {
      void load();
      return;
    }
    if (!depositsChecked || depositsBlocked) return;
    beginPendingDeposit();
    navigation.navigate(Routes.DEPIX_AMOUNT_ENTRY);
  }, [
    account.status,
    beginPendingDeposit,
    depositError,
    depositsBlocked,
    depositsChecked,
    isPendingDeposit,
    load,
    lockedDeposit,
    navigation,
    pendingDeposit,
  ]);

  const ctaLabel =
    account.status === 'unavailable'
      ? t('depixPullDownToTryAgain')
      : account.status !== 'verified'
      ? t('depixVerifyAccount')
      : isPendingDeposit
      ? t('depixContinuePendingDeposit')
      : depositError
      ? t('depixPullDownToTryAgain')
      : t('depixGetDepixTitle');

  const ctaDisabled =
    account.status === 'loading' || identityConflict || (depositsBlocked && !isPendingDeposit);

  const renderItem = useCallback(
    ({ item }: { item: EulenDeposit }) =>
      AquaTransactionItem.receive({
        timestamp: new Date(item.created).getTime(),
        amountCrypto: format.fiat(item.amountBrlCents / 100, CurrencyCode.BRL),
        amountFiat: getDepositStatusLabel(item.status),
        isPending:
          isDepositPendingUserAction(item.status) || isDepositPendingProviderAction(item.status),
        isFailed: isDepositFailed(item.status),
        onTap: isDepositPendingUserAction(item.status) ? () => openDeposit(item) : undefined,
      }),
    [format, openDeposit],
  );

  const keyExtractor = useCallback((item: EulenDeposit) => String(item.depositId), []);

  const showTransactions = deposits.length > 0 || (depositError !== null && !isLoadingDeposits);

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
        disabled={ctaDisabled}
        isLoading={account.status === 'loading' || waitingForDeposits}
      />
      {identityConflict && (
        <AquaText.body2Medium
          text={t('depixKycIdentityConflict')}
          textAlign="center"
          style={{ color: theme.colors.accentDanger, marginTop: 12 }}
        />
      )}
      {depositsBlocked && (
        <AquaText.body2Medium
          text={t('depixDepositBlocked')}
          textAlign="center"
          style={{ color: theme.colors.accentDanger, marginTop: 12 }}
        />
      )}
      {showTransactions && (
        <>
          <AquaDivider height={1} style={{ marginVertical: 24 }} />
          <AquaText.subtitleSemiBold
            text={t('transactionsHeading')}
            color={theme.colors.textPrimary}
          />
          <View style={{ height: 16 }} />
        </>
      )}
    </>
  );

  const showEmpty = !isLoadingDeposits && account.status !== 'loading';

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
        data={account.status === 'verified' ? deposits : []}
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
          showEmpty ? (
            account.status === 'unavailable' || depositError !== null ? (
              <EmptyListState
                icon={<AquaIcon.warning size={24} color={theme.colors.accentDanger} />}
                title={formatError(account.status === 'unavailable' ? account.error : depositError)}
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
