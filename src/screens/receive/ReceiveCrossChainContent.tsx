/**
 * Presentational body of the cross-chain receive flow (alt-USDt → L-USDt).
 * Provider availability is resolved by the caller, because the "no provider can serve
 * this route" case replaces the whole page rather than just this body.
 *
 * States:
 * - resolving: Resolving which provider to use (skeleton)
 * - creatingOrder: Creating the swap order (skeleton)
 * - showQR: Display deposit address QR + info
 * - error: Handle failures with retry
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';
import { useAquaTheme } from '../../theme/theme';
import { useAppNavigation, Routes } from '../../navigation';
import { useLaunchUrl } from '../../hooks';
import { getServiceSupportUrl } from '../../config/urls';
import { AquaText } from '../../components/Text/AquaText';
import { AquaCard } from '../../components/Card/AquaCard';
import { AquaSkeleton } from '../../components/AquaSkeleton';
import { AquaButton } from '../../components/Button/AquaButton';
import { AquaIcon } from '../../components/Icon';
import { AquaChipLabel } from '../../components/ChipLabel';
import { AquaQrCard, AquaQrCardRef } from '../../components/QrCode';
import { ReceiveSwapInformation } from '../../components/receive/ReceiveSwapInformation';
import { ReceiveBottomNav } from '../../components/receive/ReceiveBottomNav';
import { useSwapProviderRows } from '../../components/swap/useSwapProviderRows';
import {
  Asset,
  AssetId,
  getServiceDisplayName,
  useCrossChainReceive,
  useUtils,
  useTranslation,
  type CrossChainProviderSelection,
} from '../../services';
import { useAquaToast } from '../../components';
import { logger } from '../../utils/logger';

const LOG_TAG = 'ReceiveCrossChainContent';

const QR_SIZE = 220;

const HAPTIC_OPTIONS = {
  enableVibrateFallback: true,
  ignoreAndroidSystemSettings: false,
};

export interface ReceiveCrossChainContentProps {
  /** Alt-USDt asset to receive */
  asset: Asset;
  amount?: number;
  /** Callback when "Select Network" is tapped */
  onSelectNetwork?: () => void;
  selection: CrossChainProviderSelection;
  /** Lets the caller drop the page subtitle while a terminal error is on screen. */
  onErrorStateChange?: (hasError: boolean) => void;
}

export const ReceiveCrossChainContent: React.FC<ReceiveCrossChainContentProps> = ({
  asset,
  amount,
  onSelectNetwork,
  selection,
  onErrorStateChange,
}) => {
  const { theme } = useAquaTheme();

  const {
    options: providerOptions,
    range: providerRange,
    selectedServiceType,
    canSwitch,
    selectProvider,
  } = selection;

  const [isErrorDetailsExpanded, setIsErrorDetailsExpanded] = useState(false);

  const navigation = useAppNavigation();

  const {
    state: flowState,
    order,
    errorMessage,
    errorDetail,
    retry: handleRetry,
  } = useCrossChainReceive({
    asset,
    amount,
    serviceType: selectedServiceType,
    limits: providerRange,
  });

  const { units, format, date } = useUtils();
  const { showToast } = useAquaToast();
  const { t } = useTranslation();
  const receiveAsset = Asset.fromId(AssetId.USDT_LIQUID);

  const { rows: providerRows } = useSwapProviderRows(providerOptions, asset);

  // Format network fee: "≈ $X.XX" when > 0, undefined to let component fallback to "No Fee"
  const networkFee = order?.networkFee;
  const networkFeeDisplay = useMemo(() => {
    if (!networkFee || networkFee <= 0) return undefined;
    const feeValue = units.convertFromSmallestUnit(networkFee, receiveAsset);
    return format.fiat(feeValue, undefined, { approx: true });
  }, [networkFee, receiveAsset, units, format]);

  // Provider-lookup failures never reach this body — the caller replaces the whole page.
  const hasError = flowState === 'error';

  useEffect(() => {
    onErrorStateChange?.(hasError);
  }, [hasError, onErrorStateChange]);

  const qrCardRef = useRef<AquaQrCardRef>(null);

  const depositAddress = order?.depositAddress;
  const handleCopy = useCallback(() => {
    if (!depositAddress) return;
    Clipboard.setString(depositAddress);
    ReactNativeHapticFeedback.trigger('notificationSuccess', HAPTIC_OPTIONS);
    showToast(t('addressCopied'));
    logger.log(LOG_TAG, 'Deposit address copied');
  }, [depositAddress, showToast, t]);

  const handleCopyErrorDetail = useCallback(() => {
    if (!errorDetail) return;
    Clipboard.setString(errorDetail);
    showToast(t('copiedToClipboard'));
  }, [errorDetail, showToast, t]);

  // No order exists by the time this flow reaches 'error' (order is cleared before every
  // attempt), so there is never an order id to build a provider deep-link from — this always
  // falls back to the generic help screen. Kept branch-based (rather than always navigating)
  // so it degrades to a direct provider link if that ever changes.
  const supportOrderId = order?.orderId;
  const providerSupportUrl =
    supportOrderId && selectedServiceType
      ? getServiceSupportUrl(selectedServiceType, supportOrderId)
      : null;
  const handleOpenProviderSupport = useLaunchUrl(providerSupportUrl);
  const handleContactSupport = useCallback(() => {
    if (providerSupportUrl) {
      handleOpenProviderSupport();
    } else {
      navigation.navigate(Routes.HELP_SUPPORT);
    }
  }, [providerSupportUrl, handleOpenProviderSupport, navigation]);

  const handleCaptureQR = useCallback(async () => {
    return (await qrCardRef.current?.capture()) ?? null;
  }, []);

  const renderSkeleton = () => (
    <AquaSkeleton.Group style={styles.skeletonContainer}>
      <AquaCard.surface style={styles.qrCard}>
        <AquaSkeleton.Box width={QR_SIZE} height={QR_SIZE} borderRadius={6} />
        <AquaSkeleton.Text width={180} style={{ marginTop: 16 }} />
      </AquaCard.surface>

      <View style={{ height: 24 }} />

      <AquaCard.surface style={styles.skeletonInfoCard}>
        {[1, 2, 3].map(i => (
          <View key={i}>
            {i > 1 && (
              <View style={[styles.divider, { backgroundColor: theme.colors.surfaceBackground }]} />
            )}
            <View style={styles.skeletonRow}>
              <AquaSkeleton.Text width={80} />
              <AquaSkeleton.Text width={100} />
            </View>
          </View>
        ))}
      </AquaCard.surface>
    </AquaSkeleton.Group>
  );

  // Error state
  if (hasError) {
    const errorHeadline = errorMessage || t('receiveUnexpectedError');

    return (
      <View style={styles.centerContainer}>
        <View style={[styles.errorIcon, { backgroundColor: theme.colors.accentDangerTransparent }]}>
          <AquaIcon.warning size={48} color={theme.colors.accentDanger} />
        </View>
        <View style={{ height: 24 }} />
        <AquaText.h4 text={t('somethingWentWrong')} style={{ color: theme.colors.textPrimary }} />
        <View style={{ height: 8 }} />
        <AquaText.body2
          text={errorHeadline}
          style={{ color: theme.colors.textSecondary, textAlign: 'center' }}
        />

        {errorDetail && (
          <View style={styles.errorDetailsContainer}>
            <View
              style={[
                styles.errorDetailsCard,
                {
                  backgroundColor: theme.colors.surfaceSecondary,
                  borderColor: theme.colors.surfaceBorderSecondary,
                },
              ]}
            >
              <TouchableOpacity
                style={styles.errorDetailsHeader}
                onPress={() => setIsErrorDetailsExpanded(!isErrorDetailsExpanded)}
                activeOpacity={0.7}
              >
                <AquaText.body2SemiBold text={t('details')} color={theme.colors.textPrimary} />
                {isErrorDetailsExpanded ? (
                  <AquaIcon.chevronUp size={16} color={theme.colors.textTertiary} />
                ) : (
                  <AquaIcon.chevronDown size={16} color={theme.colors.textTertiary} />
                )}
              </TouchableOpacity>

              {isErrorDetailsExpanded && (
                <View style={styles.errorDetailsContent}>
                  <AquaText.body2
                    text={errorDetail}
                    color={theme.colors.textTertiary}
                    style={styles.errorDetailsText}
                  />
                  <TouchableOpacity onPress={handleCopyErrorDetail} activeOpacity={0.7}>
                    <AquaIcon.copy size={16} color={theme.colors.textTertiary} />
                  </TouchableOpacity>
                </View>
              )}
            </View>
          </View>
        )}

        <View style={{ height: 24 }} />
        <AquaButton.primary text={t('tryAgain')} onPress={handleRetry} />
        <View style={{ height: 16 }} />
        <AquaButton.secondary text={t('commonContactSupport')} onPress={handleContactSupport} />
      </View>
    );
  }

  // `order` carries every field below, so the QR block only renders once it exists.
  if (flowState !== 'showQR' || !order) {
    return renderSkeleton();
  }

  // Show QR state
  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* QR Code Card with chip and single-use label */}
        <AquaQrCard
          ref={qrCardRef}
          value={order.depositAddress}
          assetId={asset.id}
          onPress={handleCopy}
          truncateLength={110}
          shouldWrap={true}
          chip={
            <AquaChipLabel
              message={
                asset.tokenStandard
                  ? t('receiveCrossChainOnlyFor', {
                      asset: asset.name,
                      network: asset.tokenStandard,
                    })
                  : t('receiveCrossChainOnlyForAsset', { asset: asset.name })
              }
              variant="error"
            />
          }
          headerContent={
            <View style={styles.singleUseContainer}>
              <AquaText.body2SemiBold
                text={t('commonSingleUseAddress')}
                color={theme.colors.textPrimary}
                style={{ textAlign: 'center' }}
              />
              {order.expiresAt && (
                <AquaText.caption1Medium
                  text={t('receiveCrossChainExpires', {
                    date: date.expirationDate(order.expiresAt),
                  })}
                  color={theme.colors.textSecondary}
                  style={{ textAlign: 'center' }}
                />
              )}
            </View>
          }
        />

        {/* Swap Information Card */}
        <View style={{ marginTop: 24 }}>
          <ReceiveSwapInformation
            serviceType={order.serviceType}
            sendAmount={amount}
            sendAsset={asset}
            minAmount={order.minAmount}
            maxAmount={order.maxAmount}
            feePercent={order.feePercent}
            networkFeeDisplay={networkFeeDisplay}
            orderId={order.orderId}
            onSelectNetwork={onSelectNetwork}
            onSelectProvider={
              canSwitch
                ? () =>
                    navigation.navigate(Routes.RECEIVE_PROVIDER, {
                      rows: providerRows,
                      onSelect: selectProvider,
                    })
                : undefined
            }
            onEditAmount={
              amount && providerRange
                ? () =>
                    navigation.navigate(Routes.RECEIVE_AMOUNT, {
                      assetId: asset.id,
                      initialAmount: amount,
                      minAmount: providerRange.minAmount,
                      maxAmount: providerRange.maxAmount,
                    })
                : undefined
            }
          />
          <AquaText.caption1Medium
            text={t('receiveCrossChainNoAutoRefund', {
              provider: getServiceDisplayName(order.serviceType),
            })}
            color={theme.colors.textSecondary}
            style={styles.noAutoRefund}
          />
        </View>

        <View style={styles.spacer} />
      </ScrollView>

      {/* Bottom Navigation - Copy and Share */}
      <View style={styles.bottomNav}>
        <ReceiveBottomNav
          shareValue={order.depositAddress}
          onCopy={handleCopy}
          onCaptureQR={handleCaptureQR}
        />
      </View>
    </View>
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
    paddingTop: 10,
    flexGrow: 1,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  singleUseContainer: {
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  noAutoRefund: {
    marginTop: 12,
    paddingHorizontal: 16,
  },
  qrCard: {
    paddingVertical: 24,
    paddingHorizontal: 24,
    alignItems: 'center',
    gap: 16,
  },
  errorIcon: {
    width: 80,
    height: 80,
    borderRadius: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  errorDetailsContainer: {
    width: '100%',
    marginTop: 16,
  },
  errorDetailsCard: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 16,
    gap: 12,
  },
  errorDetailsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  errorDetailsContent: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  errorDetailsText: {
    flex: 1,
    textAlign: 'left',
  },
  bottomNav: {
    paddingTop: 8,
    paddingBottom: 8,
  },
  spacer: {
    flex: 1,
    minHeight: 24,
  },
  // Skeleton styles
  skeletonContainer: {
    paddingTop: 10,
  },
  skeletonInfoCard: {
    overflow: 'hidden',
    padding: 0,
  },
  skeletonRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  divider: {
    height: 1,
    width: '100%',
  },
});
