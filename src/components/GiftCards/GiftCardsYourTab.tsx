import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { AquaIcon } from '../Icon/AquaIcon';
import { AquaListItem } from '../ListItem/AquaListItem';
import { AquaSkeleton } from '../AquaSkeleton/AquaSkeleton';
import { EmptyListState } from '../EmptyListState/EmptyListState';
import {
  formatGiftCardAmount,
  paymentPhaseLabelKey,
  useTranslation,
  useUtils,
  type GiftCardOrderSummary,
} from '../../services';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme';
import { GiftCardBrandLogo } from './GiftCardBrandLogo';

const SKELETON_ROWS = 3;
const LOGO_SIZE = 40;
const CARD_BORDER_RADIUS = 8;

interface GiftCardsYourTabProps {
  orders: GiftCardOrderSummary[];
  isLoading: boolean;
  onOrderPress?: (order: GiftCardOrderSummary) => void;
  /** Tab control + search, scrolling with the rows. */
  header: React.ReactElement;
}

export const GiftCardsYourTab: React.FC<GiftCardsYourTabProps> = ({
  orders,
  isLoading,
  onOrderPress,
  header,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const { date } = useUtils();

  if (isLoading) {
    return (
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {header}
        <View
          style={[
            styles.card,
            { backgroundColor: theme.colors.surfacePrimary, ...theme.boxShadow },
          ]}
        >
          <AquaSkeleton.Group gap={0}>
            {Array.from({ length: SKELETON_ROWS }).map((_, row) => (
              <View key={row} style={styles.skeletonRow}>
                <AquaSkeleton.Box
                  width={LOGO_SIZE}
                  height={LOGO_SIZE}
                  borderRadius={CARD_BORDER_RADIUS}
                />
                <View style={styles.skeletonRowText}>
                  <AquaSkeleton.Text width={120} />
                  <AquaSkeleton.Text width={72} />
                </View>
              </View>
            ))}
          </AquaSkeleton.Group>
        </View>
      </ScrollView>
    );
  }

  if (orders.length === 0) {
    return (
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {header}
        <EmptyListState
          icon={<AquaIcon.gift size={32} color={theme.colors.textSecondary} />}
          title={t('giftCardOrdersEmptyTitle')}
          subtitle={t('giftCardOrdersEmptyMessage')}
        />
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {header}
      <View
        style={[styles.card, { backgroundColor: theme.colors.surfacePrimary, ...theme.boxShadow }]}
      >
        {orders.map((order, index) => (
          <AquaListItem
            key={order.uuid}
            title={order.name}
            titleMaxLines={0}
            subtitle={t(paymentPhaseLabelKey(order.phase))}
            titleTrailing={formatGiftCardAmount(order.amountFiat, order)}
            subtitleTrailing={date.expirationDate(order.date)}
            onTap={onOrderPress ? () => onOrderPress(order) : undefined}
            iconLeading={
              <GiftCardBrandLogo
                name={order.name}
                imageUrl={order.logo ?? undefined}
                style={[styles.logo, { borderColor: theme.colors.surfaceBorderSecondary }]}
              />
            }
            iconTrailing={
              onOrderPress ? (
                <AquaIcon.chevronForward size={18} color={theme.colors.textSecondary} />
              ) : undefined
            }
            showSeparator={index < orders.length - 1}
          />
        ))}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  content: {
    padding: spacing.m1,
  },
  card: {
    borderRadius: CARD_BORDER_RADIUS,
    overflow: 'hidden',
  },
  logo: {
    width: LOGO_SIZE,
    height: LOGO_SIZE,
    borderRadius: CARD_BORDER_RADIUS,
    borderWidth: 1,
  },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.m1,
    padding: spacing.m1,
  },
  skeletonRowText: {
    gap: spacing.s,
  },
});
