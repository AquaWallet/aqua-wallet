import React, { useCallback } from 'react';
import { View, ScrollView, StyleSheet, StatusBar } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { RootStackParamList } from '../../navigation/types';
import { useAppNavigation, Routes } from '../../navigation';
import { AquaText } from '../../components/Text/AquaText';
import { AquaButton } from '../../components/Button/AquaButton';
import { AquaLogoIcon, AquaContextualGlassIcon, CloseIcon, AquaIcon } from '../../components/Icon';
import { AquaListItem, useCopyToClipboard } from '../../components';
import { useLaunchUrl } from '../../hooks';
import {
  formatRampPayAmount,
  formatRampReceiveAmount,
  useTranslation,
  useUtils,
} from '../../services';
import { AquaPrimitiveColors, withOpacity } from '../../theme/colors';
import { useAquaTheme } from '../../theme/theme';
import {
  getRampOrderStatusLabel,
  getRampOrderStatusColor,
} from '../../services/nativeBuys/orderStatusUtils';
import BtcSuccessIllustration from '../../../assets/svgs/success_illustrations/btc.svg';

const DARK_BLUE = AquaPrimitiveColors.palatinateBlue750;
const COPY_ICON_COLOR = withOpacity(DARK_BLUE, 0.6);

export const NativeBuysOrderSuccessScreen: React.FC = () => {
  const navigation = useAppNavigation();
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const { displayUnit, currency } = useUtils();
  const copyToClipboard = useCopyToClipboard();
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.NATIVE_BUYS_ORDER_SUCCESS>>();
  const { order } = route.params;

  const handleDone = useCallback(() => {
    navigation.reset({ index: 0, routes: [{ name: Routes.HOME }] });
  }, [navigation]);

  const handleViewOrders = useCallback(() => {
    navigation.navigate(Routes.NATIVE_BUYS_ORDERS);
  }, [navigation]);

  const handleOpenCheckout = useLaunchUrl(order.checkoutUrl);

  const statusLabel = getRampOrderStatusLabel(order.orderStatus, t);
  const statusColor = getRampOrderStatusColor(order.orderStatus, theme.colors);
  const hasCheckout = order.checkoutUrl != null;
  const orderIdLabel = t('orderId');
  const referenceLabel = t('nativeBuysOrderReference');
  const payAmountLabel = formatRampPayAmount(order);
  const receiveAmountLabel = formatRampReceiveAmount(order, displayUnit, currency);

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: AquaPrimitiveColors.aquaBlue300 }]}
      edges={['top', 'bottom']}
    >
      <StatusBar barStyle="dark-content" />

      <View style={styles.header}>
        <View style={styles.headerSpacer} />
        <AquaContextualGlassIcon
          icon={<CloseIcon color={AquaPrimitiveColors.aquaBlue500} size={24} />}
          onPress={handleDone}
        />
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.heroSection}>
          <AquaLogoIcon color={DARK_BLUE} size={172} />
          <View style={styles.gap24} />
          <BtcSuccessIllustration width={200} height={200} />
          <View style={styles.gap24} />
          <AquaText.h3SemiBold
            text={t('nativeBuysOrderPlacedTitle')}
            style={{ color: DARK_BLUE, textAlign: 'center' }}
          />
        </View>

        <View style={styles.gap24} />

        <View style={styles.detailRows}>
          <AquaListItem
            title={t('nativeBuysAmountToPay')}
            titleTrailing={payAmountLabel}
            titleColor={DARK_BLUE}
            titleTrailingColor={DARK_BLUE}
          />
          <AquaListItem
            title={t('nativeBuysAmountToReceive')}
            titleTrailing={receiveAmountLabel}
            titleColor={DARK_BLUE}
            titleTrailingColor={DARK_BLUE}
          />
          {order.orderId != null && (
            <AquaListItem
              title={orderIdLabel}
              titleTrailing={order.orderId}
              titleColor={DARK_BLUE}
              titleTrailingColor={withOpacity(DARK_BLUE, 0.7)}
              iconTrailing={<AquaIcon.copy size={18} color={COPY_ICON_COLOR} />}
              onTap={() => {
                const orderId = order.orderId;
                if (orderId != null) copyToClipboard(orderId, orderIdLabel);
              }}
            />
          )}
          {order.referenceForPayment != null && (
            <AquaListItem
              title={referenceLabel}
              titleTrailing={order.referenceForPayment}
              titleColor={DARK_BLUE}
              titleTrailingColor={withOpacity(DARK_BLUE, 0.7)}
              iconTrailing={<AquaIcon.copy size={18} color={COPY_ICON_COLOR} />}
              onTap={() => {
                const reference = order.referenceForPayment;
                if (reference != null) copyToClipboard(reference, referenceLabel);
              }}
            />
          )}
        </View>

        <View style={styles.gap16} />

        <View style={styles.statusRow}>
          <AquaText.body2 text={t('status')} style={{ color: withOpacity(DARK_BLUE, 0.7) }} />
          <View style={[styles.statusBadge, { backgroundColor: withOpacity(statusColor, 0.15) }]}>
            <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
            <AquaText.caption1SemiBold text={statusLabel} style={{ color: statusColor }} />
          </View>
        </View>
      </ScrollView>

      <View style={styles.ctaModule}>
        <AquaButton.primary
          text={t('nativeBuysViewOrders')}
          onPress={handleViewOrders}
          backgroundColor={AquaPrimitiveColors.white}
          textColor={DARK_BLUE}
        />
        {hasCheckout && (
          <>
            <View style={styles.gap16} />
            <AquaButton.tertiary
              text={t('nativeBuysOpenCheckout')}
              onPress={handleOpenCheckout}
              textColor={DARK_BLUE}
              borderColor={DARK_BLUE}
            />
          </>
        )}
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  headerSpacer: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  heroSection: {
    alignItems: 'center',
    paddingTop: 16,
  },
  detailRows: {
    borderRadius: 12,
    overflow: 'hidden',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 20,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  ctaModule: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 8,
  },
  gap16: {
    height: 16,
  },
  gap24: {
    height: 24,
  },
});
