import React, { useState } from 'react';
import { View } from 'react-native';
import { AquaButton, AquaModalSheet, AquaText } from '../../../components';
import { useTranslation } from '../../../services';
import type { Sms4SatsOrder } from '../hooks/useSms4SatsOrder';

interface RecoveryActionsProps {
  order: Sms4SatsOrder;
}

export const RecoveryActions: React.FC<RecoveryActionsProps> = ({ order }) => {
  const { t } = useTranslation();
  const [confirm, setConfirm] = useState<{
    kind: 'discard' | 'archive' | 'forget';
    action: () => Promise<void>;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const title =
    confirm?.kind === 'discard'
      ? 'sms4satsDiscardCheckout'
      : confirm?.kind === 'forget'
      ? 'sms4satsForgetUnreadableOrders'
      : 'sms4satsArchiveOrder';
  const message =
    confirm?.kind === 'discard'
      ? 'sms4satsDiscardCheckoutMessage'
      : confirm?.kind === 'forget'
      ? 'sms4satsForgetUnreadableOrdersMessage'
      : 'sms4satsArchiveOrderMessage';
  return (
    <View style={{ gap: 12 }}>
      {order.storageRecoveryRequired && (
        <>
          <AquaText.body2 text={t('sms4satsStorageUnavailable')} />
          <AquaButton.secondary text={t('sms4satsRetryRecovery')} onPress={order.retryStorage} />
          {order.unreadableOrderIds.length > 0 && (
            <AquaButton.tertiary
              text={t('sms4satsForgetUnreadableOrders')}
              onPress={() => setConfirm({ kind: 'forget', action: order.forgetUnreadableOrders })}
            />
          )}
        </>
      )}
      {order.hasPendingCheckout && !order.isCreatingOrder && (
        <AquaButton.tertiary
          text={t('sms4satsDiscardCheckout')}
          onPress={() => setConfirm({ kind: 'discard', action: order.discardCheckout })}
        />
      )}
      {order.activeOrder?.recoveryRequired && !order.activeOrder.archived && (
        <AquaButton.tertiary
          text={t('sms4satsArchiveOrder')}
          onPress={() => setConfirm({ kind: 'archive', action: order.archiveOrder })}
        />
      )}
      <AquaModalSheet
        visible={confirm !== null}
        onClose={() => {
          if (!busy) setConfirm(null);
        }}
        title={t(title)}
        message={t(message)}
        primaryButtonText={t(title)}
        onPrimaryButtonPress={async () => {
          if (busy) return;
          setBusy(true);
          try {
            await confirm?.action();
            setConfirm(null);
          } finally {
            setBusy(false);
          }
        }}
        secondaryButtonText={t('cancel')}
        onSecondaryButtonPress={() => {
          if (!busy) setConfirm(null);
        }}
      />
    </View>
  );
};
