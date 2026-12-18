/**
 * Native buys order detail screen.
 * Provider-specific fields come from NativeBuysProviderHandler.getOrderDetailFields().
 */

import React, { Fragment } from 'react';
import { View, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { TFunction } from 'i18next';
import {
  AquaText,
  AquaTopAppBar,
  AquaListItem,
  AquaDivider,
  AquaCard,
  AquaIcon,
  AquaRefreshScrollView,
  useCopyToClipboard,
} from '../../components';
import { useAquaTheme } from '../../theme/theme';
import { Routes, useAppNavigation } from '../../navigation';
import type { RootStackParamList } from '../../navigation/types';
import { useNativeBuysOrderDetail, useTranslation } from '../../services';
import { useOrderDetailFields, type OrderDetailField } from '../../services/nativeBuys/orderDetail';

interface OrderDetailFieldRowProps {
  field: OrderDetailField;
  textSecondary: string;
  accentBrand: string;
  t: TFunction;
}

const OrderDetailFieldRow: React.FC<OrderDetailFieldRowProps> = ({
  field,
  textSecondary,
  accentBrand,
  t,
}) => {
  const label = t(field.labelKey);
  const displayValue = field.displayValue ?? field.value;

  if (field.action === 'copy') {
    return (
      <AquaListItem
        title={label}
        subtitle={displayValue}
        iconTrailing={<AquaIcon.copy size={18} color={textSecondary} />}
        onTap={field.onAction}
      />
    );
  }

  if (field.action === 'link') {
    return (
      <AquaListItem
        title={label}
        titleColor={field.valueColor ?? accentBrand}
        iconTrailing={<AquaIcon.externalLink size={18} color={textSecondary} />}
        onTap={field.onAction}
      />
    );
  }

  return (
    <AquaListItem
      title={label}
      subtitleTrailing={displayValue}
      subtitleTrailingColor={field.valueColor}
    />
  );
};

export const NativeBuysOrderDetailScreen: React.FC = () => {
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.NATIVE_BUYS_ORDER_DETAIL>>();
  const { order, isRefreshing, refresh } = useNativeBuysOrderDetail(route.params.order);
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const copyToClipboard = useCopyToClipboard();
  const { t } = useTranslation();

  const { fields, destinationAmountDisplay, destinationUnitLabel } = useOrderDetailFields(order, {
    copyToClipboard,
  });

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['right', 'bottom', 'left']}
    >
      <AquaTopAppBar
        title={t('nativeBuysOrderDetailTitle')}
        showBackButton
        onBackPressed={() => navigation.goBack()}
      />

      <AquaRefreshScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshing={isRefreshing}
        onRefresh={refresh}
      >
        <View style={styles.heroSection}>
          <AquaText.h2SemiBold
            text={destinationAmountDisplay}
            style={{ color: theme.colors.textPrimary, textAlign: 'center' }}
          />
          <View style={styles.gap8} />
          <AquaText.body1SemiBold
            text={destinationUnitLabel}
            style={{ color: theme.colors.textSecondary, textAlign: 'center' }}
          />
        </View>

        <AquaCard.surface borderRadius={8}>
          {fields.map((field, index) => (
            <Fragment key={field.key}>
              <OrderDetailFieldRow
                field={field}
                textSecondary={theme.colors.textSecondary}
                accentBrand={theme.colors.accentBrand}
                t={t}
              />
              {index < fields.length - 1 && <AquaDivider />}
            </Fragment>
          ))}
        </AquaCard.surface>
      </AquaRefreshScrollView>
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
    gap: 24,
  },
  heroSection: {
    alignItems: 'center',
    paddingTop: 8,
    paddingBottom: 4,
  },
  gap8: {
    height: 8,
  },
});
