import React, { useCallback, useEffect, useMemo } from 'react';
import { View, StyleSheet } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';
import { useAquaTheme } from '../../theme/theme';
import { AquaTypography } from '../../theme/typography';
import { AquaCard } from '../Card/AquaCard';
import { AquaListItem } from '../ListItem/AquaListItem';
import { AquaText } from '../Text/AquaText';
import { AquaIcon } from '../Icon';
import { AquaAssetIcon } from '../Icon/AquaAssetIcon';
import { SWAP_PROVIDER_LOGOS, type CrossChainServiceType } from '../swap/providerLogos';
import { useServiceFeePercentDisplay } from '../swap/useSwapProviderRows';
import { useUtils, Asset, useTranslation } from '../../services';
import { getServiceDisplayName } from '../../services/swap/swapOrderUtils';
import type { ServiceType } from '../../services/swap/types';
import { useAquaToast } from '../Toast';
import { logger } from '../../utils/logger';

const LOG_TAG = 'ReceiveSwapInformation';

const HAPTIC_OPTIONS = {
  enableVibrateFallback: true,
  ignoreAndroidSystemSettings: false,
};

export interface ReceiveSwapInformationProps {
  serviceType: ServiceType;
  /** Send amount in smallest unit (undefined for variable-rate/SideShift) */
  sendAmount?: number;
  sendAsset: Asset;
  minAmount: number;
  maxAmount: number;
  feePercent: number;
  networkFeeDisplay?: string;
  orderId?: string;
  onSelectNetwork?: () => void;
  onSelectProvider?: () => void;
  onEditAmount?: () => void;
}

export const ReceiveSwapInformation: React.FC<ReceiveSwapInformationProps> = ({
  serviceType,
  sendAmount,
  sendAsset,
  minAmount,
  maxAmount,
  feePercent,
  networkFeeDisplay,
  orderId,
  onSelectNetwork,
  onSelectProvider,
  onEditAmount,
}) => {
  const { theme } = useAquaTheme();
  const { format } = useUtils();
  const { showToast } = useAquaToast();
  const { t } = useTranslation();

  const amountDisplay =
    sendAmount && sendAmount > 0
      ? format.crypto(sendAmount, sendAsset, undefined, {
          withTicker: true,
          decimalPlaces: 2,
          removeTrailingZeros: true,
        })
      : undefined;

  const rangeDisplay = useMemo(() => {
    const minDisplay = format.crypto(minAmount, sendAsset, undefined, {
      withTicker: false,
      decimalPlaces: 2,
    });
    const maxDisplay = format.crypto(maxAmount, sendAsset, undefined, {
      withTicker: false,
      decimalPlaces: 2,
    });
    return `${minDisplay} - ${maxDisplay} ${sendAsset.ticker}`;
  }, [minAmount, maxAmount, sendAsset, format]);

  const providerName = getServiceDisplayName(serviceType);
  const feeDisplay = useServiceFeePercentDisplay(feePercent);
  // SWAP_PROVIDER_LOGOS covers only the cross-chain providers, while the prop takes any ServiceType.
  const ProviderLogo: React.FC<{ size?: number }> | undefined =
    SWAP_PROVIDER_LOGOS[serviceType as CrossChainServiceType];

  useEffect(() => {
    if (!ProviderLogo) {
      logger.error(LOG_TAG, `No provider logo registered for service type: ${serviceType}`);
    }
  }, [ProviderLogo, serviceType]);

  const handleCopyOrderId = useCallback(() => {
    if (!orderId) return;
    Clipboard.setString(orderId);
    ReactNativeHapticFeedback.trigger('notificationSuccess', HAPTIC_OPTIONS);
    showToast(t('copiedToClipboard'));
    logger.log(LOG_TAG, 'Swap ID copied to clipboard');
  }, [orderId, showToast, t]);

  return (
    <AquaCard.surface style={styles.card}>
      <AquaListItem
        iconLeading={<AquaAssetIcon asset={sendAsset} size={24} />}
        title={t('network')}
        titleTrailing={sendAsset.getNetworkDisplayName()}
        titleTrailingTextStyle={AquaTypography.body2SemiBold}
        onTap={onSelectNetwork}
        iconTrailing={<AquaIcon.chevronForward size={18} color={theme.colors.textSecondary} />}
      />

      <View style={[styles.divider, { backgroundColor: theme.colors.surfaceBackground }]} />

      <AquaListItem
        iconLeading={ProviderLogo ? <ProviderLogo size={24} /> : undefined}
        title={t('provider')}
        titleTrailing={providerName}
        onTap={onSelectProvider}
        iconTrailing={
          onSelectProvider ? (
            <AquaIcon.chevronForward size={18} color={theme.colors.textSecondary} />
          ) : undefined
        }
      />

      <View style={[styles.divider, { backgroundColor: theme.colors.surfaceBackground }]} />

      {amountDisplay ? (
        <>
          <AquaListItem
            iconLeading={<AquaIcon.edit size={24} color={theme.colors.textPrimary} />}
            title={t('amount')}
            subtitle={amountDisplay}
            onTap={onEditAmount}
            iconTrailing={
              onEditAmount ? (
                <AquaIcon.chevronForward size={18} color={theme.colors.textSecondary} />
              ) : undefined
            }
          />

          <View style={[styles.divider, { backgroundColor: theme.colors.surfaceBackground }]} />

          <AquaListItem title={t('range')} subtitleTrailing={rangeDisplay} />
        </>
      ) : (
        <AquaListItem title={t('range')} titleTrailing={rangeDisplay} />
      )}

      <View style={[styles.divider, { backgroundColor: theme.colors.surfaceBackground }]} />

      <AquaListItem title={t('receiveAssetScreenSwapServiceFee')} titleTrailing={feeDisplay} />

      <View style={[styles.divider, { backgroundColor: theme.colors.surfaceBackground }]} />

      <AquaListItem
        title={t('receiveProcessingFee', { provider: providerName })}
        titleTrailing={networkFeeDisplay || t('noFee')}
      />

      {orderId && (
        <>
          <View style={[styles.divider, { backgroundColor: theme.colors.surfaceBackground }]} />
          <AquaListItem
            title={t('swapId')}
            contentWidget={
              <AquaText.body2Medium text={orderId} style={{ color: theme.colors.textSecondary }} />
            }
            onTap={handleCopyOrderId}
            iconTrailing={<AquaIcon.copy size={18} color={theme.colors.textSecondary} />}
          />
        </>
      )}
    </AquaCard.surface>
  );
};

const styles = StyleSheet.create({
  card: {
    overflow: 'hidden',
    padding: 0,
  },
  divider: {
    height: 1,
    width: '100%',
  },
});
