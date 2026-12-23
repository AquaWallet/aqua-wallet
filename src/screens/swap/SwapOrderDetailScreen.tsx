import React, { useCallback, useState } from 'react';
import { View, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Clipboard from '@react-native-clipboard/clipboard';
import { useAquaTheme } from '../../theme/theme';
import {
  AquaText,
  AquaTopAppBar,
  AquaListItem,
  AquaDivider,
  AquaCard,
  AquaIcon,
  AquaAddressText,
  useAquaToast,
} from '../../components';
import { useSwapOrder, useUtils, Asset, AssetId, useTranslation } from '../../services';
import { useLaunchUrl } from '../../hooks';
import {
  getStatusLabel,
  getStatusColor,
  getOrderProviderName,
  truncateString,
  formatOrderErrorMessage,
  hasMismatchedSwapSecrets,
  lnSwapDataJson,
} from '../../services/swap/swapOrderUtils';
import { getServiceSupportUrl } from '../../config/urls';
import { getProviderOrderUrl } from '../../services/swap/swapOrderUtils';
import { useAppNavigation, Routes } from '../../navigation';
import { useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { RootStackParamList } from '../../navigation/types';
import { ServiceType, SwapOrderStatus } from '../../services/swap/types';
import { getLnSwapKind, LnSwapKind } from '../../services/swap/lightning/LnSwapTypes';
import { lnSwapRetriesEnded } from '../../services/swap/lightning/lnSwapRetrySchedule';

export const SwapOrderDetailScreen: React.FC = () => {
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.SWAP_ORDER_DETAIL>>();
  const { orderId } = route.params;
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { showToast } = useAquaToast();
  const { t } = useTranslation();

  const { order, isLoading, retrySettlement, canSignSettlement } = useSwapOrder(orderId);

  const copyToClipboard = useCallback(
    (text: string, label: string) => {
      Clipboard.setString(text);
      showToast(t('swapOrderDetailCopied', { label }));
    },
    [showToast, t],
  );

  const openSupport = useLaunchUrl(
    order ? getServiceSupportUrl(order.serviceType, order.orderId) : null,
  );
  const openProviderOrder = useLaunchUrl(
    order ? getProviderOrderUrl(order.serviceType, order.orderId) : null,
  );

  const hasProviderOrderUrl = !!order && !!getProviderOrderUrl(order.serviceType, order.orderId);

  const { format, date, units } = useUtils();

  const statusLabel = order ? getStatusLabel(order.status) : '-';
  const statusColor = order
    ? getStatusColor(order.status, theme.colors)
    : theme.colors.textSecondary;
  const serviceDisplayName = order ? getOrderProviderName(order) : '-';

  const isLightning = order?.serviceType === ServiceType.BOLTZ;
  const claimPending =
    !!order &&
    isLightning &&
    canSignSettlement &&
    getLnSwapKind(order) === LnSwapKind.REVERSE &&
    // A broadcast claim can still drop from the mempool, so the action stays until it confirms.
    (order.status === SwapOrderStatus.CLAIMING ||
      (!order.claimTxHash &&
        (order.status === SwapOrderStatus.PROCESSING ||
          order.status === SwapOrderStatus.EXCHANGING)));
  // The claim is on its way, so the copy must not say the payment is unclaimed.
  const claimSent =
    claimPending && order.status === SwapOrderStatus.CLAIMING && !!order.claimTxHash;
  const refundPending =
    !!order &&
    isLightning &&
    getLnSwapKind(order) === LnSwapKind.SUBMARINE &&
    !!order.onchainTxHash &&
    !order.refundTxHash &&
    !hasMismatchedSwapSecrets(order) &&
    (order.status === SwapOrderStatus.FAILED ||
      order.status === SwapOrderStatus.EXPIRED ||
      order.status === SwapOrderStatus.INVALID);
  // Past the window only the manual action settles the order, so the copy must not promise retries.
  const retriesEnded =
    !!order && isLightning && lnSwapRetriesEnded(Date.now() - order.createdAt.getTime());

  const [isRetrying, setIsRetrying] = useState(false);
  const onRetrySettlement = useCallback(async () => {
    if (isRetrying) return;
    setIsRetrying(true);
    try {
      const outcome = await retrySettlement();
      showToast(
        outcome === 'settled'
          ? t('swapOrderDetailSettled')
          : outcome === 'pending'
          ? t(
              retriesEnded
                ? 'swapOrderDetailSettlementPendingRetriesEnded'
                : 'swapOrderDetailSettlementPending',
            )
          : t('swapOrderDetailSettlementFailed'),
      );
    } finally {
      setIsRetrying(false);
    }
  }, [isRetrying, retriesEnded, retrySettlement, showToast, t]);

  // Format amounts (stored as smallest-unit strings in DB)
  const sendAsset = order ? Asset.fromId(order.fromAsset as AssetId) : null;
  const receiveAsset = order ? Asset.fromId(order.toAsset as AssetId) : null;
  // Boltz stores the BOLT11 invoice in whichever of deposit/settle address is the Lightning
  // side, so those rows get middle-ellipsis instead of wrapping a ~300-char string.
  const isLightningDeposit = !!sendAsset?.isLightning();
  const isLightningSettle = !!receiveAsset?.isLightning();
  const isLightningSend = isLightning && isLightningSettle;
  const depositNum = order?.depositAmount ? Number(order.depositAmount) : NaN;
  const formattedDepositAmount =
    !isNaN(depositNum) && depositNum > 0 && sendAsset
      ? format.crypto(depositNum, sendAsset, undefined, {
          withTicker: true,
          compactStablecoin: true,
        })
      : '-';
  const settleNum = order?.settleAmount ? Number(order.settleAmount) : NaN;
  const formattedSettleAmount =
    !isNaN(settleNum) && settleNum > 0 && receiveAsset
      ? format.crypto(settleNum, receiveAsset, undefined, {
          withTicker: true,
          compactStablecoin: true,
        })
      : '-';

  if (isLoading || !order) {
    return (
      <SafeAreaView
        style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
        edges={['top']}
      >
        <AquaTopAppBar
          title={t('swapOrder')}
          showBackButton
          onBackPressed={() => navigation.goBack()}
        />
        <View style={styles.loadingContainer}>
          <AquaText.body1
            text={isLoading ? t('swapOrderDetailLoading') : t('swapOrderDetailNotFound')}
            style={{ color: theme.colors.textSecondary }}
          />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['right', 'bottom', 'left']}
    >
      <AquaTopAppBar
        title={t('swapOrder')}
        showBackButton
        onBackPressed={() => navigation.goBack()}
      />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <AquaCard.surface borderRadius={8}>
          <AquaListItem
            title={t('status')}
            subtitleTrailing={statusLabel}
            subtitleTrailingColor={statusColor}
          />
          <AquaDivider />

          <AquaListItem
            title={t('service')}
            subtitleTrailing={serviceDisplayName}
            iconTrailing={
              hasProviderOrderUrl ? (
                <AquaIcon.externalLink size={18} color={theme.colors.textSecondary} />
              ) : undefined
            }
            onTap={hasProviderOrderUrl ? openProviderOrder : undefined}
          />
          <AquaDivider />

          <AquaListItem
            title={t('created')}
            subtitleTrailing={date.transaction(order.createdAt.getTime())}
          />
          <AquaDivider />

          {order.expiresAt && !isLightning && (
            <>
              <AquaListItem
                title={t('swapOrderDetailExpires')}
                subtitleTrailing={date.transaction(order.expiresAt!.getTime())}
              />
              <AquaDivider />
            </>
          )}

          <AquaListItem
            title={t('from')}
            subtitleTrailing={sendAsset ? units.getAssetUnitLabel(sendAsset) : order.fromAsset}
          />
          <AquaDivider />

          <AquaListItem
            title={t('to')}
            subtitleTrailing={receiveAsset ? units.getAssetUnitLabel(receiveAsset) : order.toAsset}
          />
          <AquaDivider />

          <AquaListItem title={t('depositAmount')} subtitleTrailing={formattedDepositAmount} />
          <AquaDivider />

          <AquaListItem
            title={t('swapOrderDetailReceiveAmount')}
            subtitleTrailing={formattedSettleAmount}
          />
          <AquaDivider />

          <AquaListItem
            title={t('swapId')}
            subtitle={truncateString(order.orderId, 32)}
            iconTrailing={<AquaIcon.copy size={18} color={theme.colors.textSecondary} />}
            onTap={() => copyToClipboard(order.orderId, t('swapId'))}
          />
          <AquaDivider />

          {order.depositAddress && (
            <>
              <AquaListItem
                title={
                  isLightningSend ? t('sendTransactionDetailsLockupAddress') : t('depositAddress')
                }
                contentWidget={
                  <AquaAddressText
                    address={order.depositAddress}
                    color={theme.colors.textSecondary}
                    truncate={isLightningDeposit}
                    truncateLength={64}
                    shouldWrap={!isLightningDeposit}
                  />
                }
                iconTrailing={<AquaIcon.copy size={18} color={theme.colors.textSecondary} />}
                onTap={() =>
                  copyToClipboard(
                    order.depositAddress,
                    isLightningSend
                      ? t('sendTransactionDetailsLockupAddress')
                      : t('swapOrderDetailDepositAddressLabel'),
                  )
                }
              />
              <AquaDivider />
            </>
          )}

          {order.settleAddress && (
            <>
              <AquaListItem
                title={t('swapOrderDetailReceiveAddress')}
                contentWidget={
                  <AquaAddressText
                    address={order.settleAddress}
                    color={theme.colors.textSecondary}
                    truncate={isLightningSettle}
                    truncateLength={64}
                    shouldWrap={!isLightningSettle}
                  />
                }
                iconTrailing={<AquaIcon.copy size={18} color={theme.colors.textSecondary} />}
                onTap={() =>
                  copyToClipboard(order.settleAddress, t('swapOrderDetailReceiveAddressLabel'))
                }
              />
              <AquaDivider />
            </>
          )}

          {order.onchainTxHash && (
            <>
              <AquaListItem
                title={t('swapOrderDetailDepositTx')}
                subtitle={truncateString(order.onchainTxHash, 28)}
                iconTrailing={<AquaIcon.copy size={18} color={theme.colors.textSecondary} />}
                onTap={() =>
                  copyToClipboard(order.onchainTxHash!, t('swapOrderDetailTransactionHashLabel'))
                }
              />
              <AquaDivider />
            </>
          )}

          {order.payoutTxHash && (
            <>
              <AquaListItem
                title={t('swapOrderDetailPayoutTx')}
                subtitle={truncateString(order.payoutTxHash, 28)}
                iconTrailing={<AquaIcon.copy size={18} color={theme.colors.textSecondary} />}
                onTap={() =>
                  copyToClipboard(order.payoutTxHash!, t('swapOrderDetailPayoutTransactionLabel'))
                }
              />
              <AquaDivider />
            </>
          )}

          {order.refundTxHash && (
            <>
              <AquaListItem
                title={t('swapOrderDetailRefundTx')}
                subtitle={truncateString(order.refundTxHash, 28)}
                iconTrailing={<AquaIcon.copy size={18} color={theme.colors.textSecondary} />}
                onTap={() =>
                  copyToClipboard(order.refundTxHash!, t('swapOrderDetailRefundTransactionLabel'))
                }
              />
              <AquaDivider />
            </>
          )}

          {order.claimTxHash && (
            <>
              <AquaListItem
                title={t('swapOrderDetailClaimTx')}
                subtitle={truncateString(order.claimTxHash, 28)}
                iconTrailing={<AquaIcon.copy size={18} color={theme.colors.textSecondary} />}
                onTap={() =>
                  copyToClipboard(order.claimTxHash!, t('swapOrderDetailClaimTransactionLabel'))
                }
              />
              <AquaDivider />
            </>
          )}

          {order.errorMessage && (
            <>
              <AquaListItem
                title={t('error')}
                subtitle={formatOrderErrorMessage(order.errorMessage)}
                subtitleColor={theme.colors.accentDanger}
              />
              <AquaDivider />
            </>
          )}

          {(claimPending || refundPending) && (
            <>
              <AquaListItem
                title={t(
                  claimPending
                    ? 'swapOrderDetailClaimPendingTitle'
                    : 'swapOrderDetailRefundPendingTitle',
                )}
                subtitle={t(
                  claimSent
                    ? retriesEnded
                      ? 'swapOrderDetailClaimSentBodyRetriesEnded'
                      : 'swapOrderDetailClaimSentBody'
                    : claimPending
                    ? retriesEnded
                      ? 'swapOrderDetailClaimPendingBodyRetriesEnded'
                      : 'swapOrderDetailClaimPendingBody'
                    : 'swapOrderDetailRefundPendingBody',
                )}
              />
              <AquaDivider />
              <AquaListItem
                title={t(
                  claimSent
                    ? 'swapOrderDetailClaimSendAgain'
                    : claimPending
                    ? 'swapOrderDetailClaimNow'
                    : 'swapOrderDetailRefundNow',
                )}
                titleColor={isRetrying ? theme.colors.textSecondary : theme.colors.accentBrand}
                iconTrailing={
                  <AquaIcon.chevronForward size={18} color={theme.colors.textSecondary} />
                }
                onTap={isRetrying ? undefined : onRetrySettlement}
              />
              <AquaDivider />
            </>
          )}

          {isLightning && (
            <>
              <AquaListItem
                title={t('serviceCopySwapData', { serviceName: serviceDisplayName })}
                titleColor={theme.colors.accentBrand}
                iconTrailing={<AquaIcon.copy size={18} color={theme.colors.textSecondary} />}
                onTap={() =>
                  copyToClipboard(
                    lnSwapDataJson(order),
                    t('swapOrderDetailSwapDataLabel', { serviceName: serviceDisplayName }),
                  )
                }
              />
              <AquaDivider />
            </>
          )}

          <AquaListItem
            title={t('commonContactSupport')}
            titleColor={theme.colors.accentBrand}
            iconTrailing={<AquaIcon.externalLink size={18} color={theme.colors.textSecondary} />}
            onTap={openSupport}
          />
        </AquaCard.surface>
      </ScrollView>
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
    padding: 16,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
