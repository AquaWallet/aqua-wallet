import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  AquaIcon,
  AquaLinearProgressIndicator,
  AquaSwipeableRow,
  AquaListItem,
  AquaTransactionIcon,
  AquaModalSheet,
  EmptyListState,
} from '../../../../components';
import { useAquaTheme } from '../../../../theme/theme';
import { useTranslation, useUtils } from '../../../../services';
import { TransactionType } from '../../../../services/transactions/types';
import { isSms4SatsTerminal } from '../../Sms4SatsInternalService';
import type { useSms4SatsOrder } from '../../hooks/useSms4SatsOrder';
import type { Sms4SatsActiveOrder } from '../../types';
import { isSms4SatsPaymentReleased } from '../orderDisplay';

interface Props {
  order: ReturnType<typeof useSms4SatsOrder>;
  onOpen: (id: string) => void;
}
export const OrdersView: React.FC<Props> = ({ order, onOpen }) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const { date } = useUtils();
  const [deleting, setDeleting] = useState<Sms4SatsActiveOrder | null>(null);
  const [busy, setBusy] = useState(false);
  const row = (item: Sms4SatsActiveOrder) => {
    const pending = !item.archived && !isSms4SatsTerminal(item);
    const failed = !pending && !item.archived && item.snapshot.status !== 'completed';
    const createdDate = date.expirationDate(
      new Date(item.snapshot.completedAt ?? item.createdAt).getTime(),
    );
    const status = item.archived
      ? t('sms4satsTrackingStopped')
      : pending
      ? t('sms4satsWaitingCode')
      : failed
      ? isSms4SatsPaymentReleased(item)
        ? t('refunded')
        : t('sms4satsOrderEnded')
      : t('sms4satsCodeReceived');
    const label = `${item.service.name}, ${status}, ${createdDate}`;
    return (
      <AquaSwipeableRow
        key={item.orderId}
        enabled={!!item.archived || isSms4SatsTerminal(item)}
        accessibilityLabel={label}
        onPress={() => onOpen(item.orderId)}
        onDelete={() => {
          if (item.archived) setDeleting(item);
          else void order.deleteOrder(item.orderId);
        }}
        deleteLabel={t('sms4satsDeleteOrderDescription', { order: label })}
        actionIcon={<AquaIcon.trashDelete size={24} color={theme.colors.accentDanger} />}
      >
        <View
          accessible={false}
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
        >
          <AquaListItem
            title={item.service.name}
            onTap={() => onOpen(item.orderId)}
            style={{ minHeight: 72 }}
            iconLeading={
              <AquaTransactionIcon
                type={pending ? TransactionType.RECEIVE : TransactionType.SEND}
                isFailed={failed}
                icon={
                  <AquaIcon.envelope
                    size={18}
                    color={pending ? theme.colors.accentSuccess : theme.colors.textSecondary}
                  />
                }
              />
            }
            subtitle={pending ? undefined : item.archived || failed ? status : createdDate}
            subtitleColor={failed ? theme.colors.accentDanger : theme.colors.textSecondary}
            contentWidget={
              pending ? (
                <AquaLinearProgressIndicator style={{ width: '100%', marginTop: 4 }} />
              ) : undefined
            }
          />
        </View>
      </AquaSwipeableRow>
    );
  };
  const active = order.orders.filter(item => !item.archived && !isSms4SatsTerminal(item));
  const complete = order.orders.filter(item => item.archived || isSms4SatsTerminal(item));
  return (
    <View style={styles.container}>
      {order.orders.length === 0 && (
        <EmptyListState
          title={t('sms4satsNoOrders')}
          icon={<AquaIcon.envelope size={24} color={theme.colors.textTertiary} />}
        />
      )}
      {active.map(item => (
        <View key={item.orderId} style={styles.group}>
          {row(item)}
        </View>
      ))}
      {complete.length > 0 && (
        <View style={[styles.group, { backgroundColor: theme.colors.surfaceBorderSecondary }]}>
          {complete.map(row)}
        </View>
      )}
      <AquaModalSheet
        visible={deleting !== null}
        title={t('delete')}
        message={t('sms4satsDeleteArchivedOrderMessage')}
        onClose={() => {
          if (!busy) setDeleting(null);
        }}
        primaryButtonText={t('delete')}
        onPrimaryButtonPress={async () => {
          if (busy || !deleting) return;
          setBusy(true);
          try {
            await order.deleteOrder(deleting.orderId);
            setDeleting(null);
          } finally {
            setBusy(false);
          }
        }}
        secondaryButtonText={t('cancel')}
        onSecondaryButtonPress={() => {
          if (!busy) setDeleting(null);
        }}
      />
    </View>
  );
};
const styles = StyleSheet.create({
  container: { gap: 16 },
  group: { borderRadius: 8, overflow: 'hidden' },
});
