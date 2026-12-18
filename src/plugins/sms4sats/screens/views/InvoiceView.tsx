import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  AquaButton,
  AquaCard,
  AquaFeeTile,
  AquaListItem,
  AquaText,
  AquaTransactionSummary,
} from '../../../../components';
import { ConfirmationSlider } from '../../../../components/send';
import { AquaTypography } from '../../../../theme/typography';
import { useAquaTheme } from '../../../../theme/theme';
import { Asset, AssetId, useTranslation } from '../../../../services';
import type { useSms4SatsOrder } from '../../hooks/useSms4SatsOrder';

interface Props {
  order: ReturnType<typeof useSms4SatsOrder>;
  onAddFunds: () => void;
  onChangeSelection: () => void;
}
export const InvoiceView: React.FC<Props> = ({ order, onAddFunds, onChangeSelection }) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const mounted = useRef(true);
  const [sliderWidth, setSliderWidth] = useState(0);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const active = order.activeOrder;
  if (!active) return null;
  const needsNewInvoice = active.paymentNeedsNewInvoice;
  const paymentError = needsNewInvoice ? t('sms4satsNewInvoiceRequired') : order.paymentError;
  const totalFiat =
    order.requiredLbtcAmount === null
      ? null
      : order.format.satoshisToFiat(order.requiredLbtcAmount);
  const feeFiat =
    order.estimatedSwapFee === null ? null : order.format.satoshisToFiat(order.estimatedSwapFee);
  const insufficient =
    !order.isLoadingEstimateFee &&
    order.requiredLbtcAmount !== null &&
    !order.hasSufficientLbtcBalance;
  return (
    <View style={styles.container}>
      <AquaTransactionSummary
        asset={Asset.fromId(AssetId.LBTC)}
        assetTicker={order.assetTicker}
        amountCrypto={order.summaryAmountDisplay}
        amountFiat={totalFiat === null ? undefined : order.format.fiat(-totalFiat)}
      />
      <AquaCard.surface borderRadius={8} style={styles.panel}>
        <AquaListItem
          title={t('country')}
          titleTrailingTextStyle={AquaTypography.body2}
          titleTrailing={
            active.country.id === 'auto' ? t('sms4satsAutoSelect') : active.country.name
          }
          showSeparator
        />
        <AquaListItem
          title={t('service')}
          titleTrailingTextStyle={AquaTypography.body2}
          titleTrailing={active.service.name}
        />
      </AquaCard.surface>
      {!needsNewInvoice && !order.feePreviewError && (
        <AquaFeeTile.liquid
          title={t('feeOptionStandard')}
          amountCrypto={
            order.isLoadingEstimateFee
              ? t('sms4satsEstimatingFee')
              : order.estimatedSwapFeeDisplay ?? '—'
          }
          amountFiat={feeFiat === null ? undefined : order.format.fiat(feeFiat)}
          size={164}
          isSelected
          style={{ marginTop: 16 }}
        />
      )}
      {order.feePreviewError && (
        <AquaCard.surface borderRadius={8} style={{ marginTop: 16 }}>
          <AquaListItem title={t('feeEstimationFailed')} subtitle={order.feePreviewError} />
        </AquaCard.surface>
      )}
      {insufficient && (
        <AquaText.caption1Medium
          text={t('sms4satsNotEnoughFundsRequired', { amount: order.requiredLbtcAmountDisplay })}
          color={theme.colors.accentDanger}
          style={{ marginTop: 16 }}
        />
      )}
      <View style={styles.spacer} />
      {needsNewInvoice ? null : insufficient || order.feePreviewNeedsFunds ? (
        <AquaButton.primary text={t('transactionAddFunds')} onPress={onAddFunds} />
      ) : !order.feePreviewError ? (
        <View
          style={{ marginHorizontal: 16 }}
          onLayout={event => setSliderWidth(event.nativeEvent.layout.width)}
        >
          {sliderWidth > 0 && (
            <ConfirmationSlider
              width={sliderWidth}
              key={active.orderId}
              text={t('nativeBuysSlideToBuy')}
              onConfirm={() => {
                if (mounted.current) void order.payFromWallet();
              }}
              enabled={!order.isPayFromWalletDisabled}
              sliderState={
                order.isDispatchingPayment ? 'inProgress' : order.paymentError ? 'error' : 'initial'
              }
            />
          )}
        </View>
      ) : null}
      {paymentError && (
        <AquaText.caption1Medium
          text={paymentError}
          color={theme.colors.accentDanger}
          style={{ marginTop: 16 }}
        />
      )}
      {(order.feePreviewError || paymentError) && (
        <AquaButton.secondary
          text={t('sms4satsChangeSelection')}
          onPress={onChangeSelection}
          isLoading={order.isCancellingOrder}
          disabled={!order.canCancelOrder || order.isCancellingOrder}
          style={{ marginTop: 16 }}
        />
      )}
    </View>
  );
};
const styles = StyleSheet.create({
  container: { flex: 1 },
  panel: { marginTop: 16, overflow: 'hidden' },
  spacer: { flex: 1, minHeight: 24 },
});
