import React from 'react';
import { StyleSheet, View } from 'react-native';
import { AquaButton, AquaCard, AquaIcon, AquaListItem, AquaText } from '../../../../components';
import { AquaTypography } from '../../../../theme/typography';
import { useAquaTheme } from '../../../../theme/theme';
import {
  useTranslation,
  useAmountValidation,
  Asset,
  AssetId,
  useUtils,
} from '../../../../services';
import type { useSms4SatsOrder } from '../../hooks/useSms4SatsOrder';
import { isSms4SatsTerminal } from '../../Sms4SatsInternalService';

interface Props {
  order: ReturnType<typeof useSms4SatsOrder>;
  onPickCountry: () => void;
  onPickService: () => void;
  onCreate: () => void;
  onAddFunds: () => void;
}
export const SelectionView: React.FC<Props> = ({
  order,
  onPickCountry,
  onPickService,
  onCreate,
  onAddFunds,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const { displayUnit, currency } = useUtils();
  const validation = useAmountValidation({
    amount: order.quotedPriceSats ?? 0,
    balance: order.lbtcBalance,
    target: { kind: 'crypto', asset: Asset.fromId(AssetId.LBTC), displayUnit, currency },
  });
  const insufficient = order.quotedPriceSats !== null && !validation.isValid;
  const unresolved = order.orders.some(item => !item.archived && !isSms4SatsTerminal(item));
  const selectionLocked =
    order.isCreatingOrder ||
    unresolved ||
    order.hasPendingCheckout ||
    order.storageRecoveryRequired;
  return (
    <View style={styles.container}>
      <AquaText.body1SemiBold text={t('sms4satsYourOrder')} color={theme.colors.textPrimary} />
      <AquaCard.surface borderRadius={8} style={styles.panel}>
        <AquaListItem
          title={t('country')}
          titleTrailingTextStyle={AquaTypography.body2}
          titleTrailing={
            order.selectedCountry?.id === 'auto'
              ? t('sms4satsAutoSelect')
              : order.selectedCountry?.name ?? t('sms4satsSelectCountry')
          }
          onTap={
            !selectionLocked && order.countries.length && !order.isLoadingCountries
              ? onPickCountry
              : undefined
          }
          iconTrailing={<AquaIcon.chevronForward size={18} color={theme.colors.textSecondary} />}
          showSeparator
        />
        <AquaListItem
          title={t('service')}
          titleTrailingTextStyle={AquaTypography.body2}
          titleTrailing={order.selectedService?.name ?? t('sms4satsSelectService')}
          onTap={
            !selectionLocked && order.services.length && !order.isLoadingServices
              ? onPickService
              : undefined
          }
          iconTrailing={<AquaIcon.chevronForward size={18} color={theme.colors.textSecondary} />}
        />
      </AquaCard.surface>
      <AquaCard.surface borderRadius={8} style={{ marginTop: 24 }}>
        <AquaListItem
          title={t('sms4satsPrice')}
          titleTrailingTextStyle={AquaTypography.body2}
          titleTrailing={
            order.isLoadingPrice
              ? t('sms4satsFetchingPrice')
              : order.pricePreviewDisplay ??
                (order.priceLoadFailed
                  ? t('sms4satsPriceUnavailable')
                  : t('sms4satsSelectServicePlaceholder'))
          }
          subtitleTrailing={order.pricePreviewFiatDisplay ?? undefined}
        />
      </AquaCard.surface>
      {order.quotedPriceSats !== null && (
        <AquaText.caption1Medium
          text={t('sms4satsFeesExtra')}
          color={theme.colors.textSecondary}
          style={{ marginTop: 8 }}
        />
      )}
      {order.priceLoadFailed && order.priceError && (
        <AquaText.caption1Medium
          text={order.priceError}
          color={theme.colors.accentDanger}
          style={{ marginTop: 16 }}
        />
      )}
      {insufficient && (
        <AquaText.caption1Medium
          text={t('sms4satsBalanceRequired', {
            amount: order.format.cryptoSats(order.lbtcBalance),
          })}
          color={theme.colors.accentDanger}
          style={{ marginTop: 16 }}
        />
      )}
      {!order.isLoadingCountries && order.countries.length === 0 && (
        <AquaButton.tertiary text={t('tryAgain')} onPress={order.refreshSelection} />
      )}
      {order.hasPendingCheckout && (
        <AquaText.caption1Medium
          text={t('sms4satsCheckoutPending')}
          color={theme.colors.textSecondary}
          style={{ marginTop: 16 }}
        />
      )}
      <View style={styles.spacer} />
      <AquaButton.primary
        text={
          unresolved
            ? t('sms4satsViewOrder')
            : order.hasPendingCheckout
            ? t('tryAgain')
            : insufficient
            ? t('transactionAddFunds')
            : t('sms4satsCreateOrder')
        }
        onPress={
          unresolved || order.hasPendingCheckout ? onCreate : insufficient ? onAddFunds : onCreate
        }
        disabled={!unresolved && !insufficient && !order.canCreateOrder}
        isLoading={order.isCreatingOrder}
      />
    </View>
  );
};
const styles = StyleSheet.create({
  container: { flex: 1 },
  panel: { overflow: 'hidden', marginTop: 8 },
  spacer: { flex: 1, minHeight: 24 },
});
