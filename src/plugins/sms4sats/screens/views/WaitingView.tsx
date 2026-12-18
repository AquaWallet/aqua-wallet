import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import {
  AquaButton,
  AquaCard,
  AquaCountdown,
  AquaIcon,
  AquaIndefiniteProgressIndicator,
  AquaListItem,
  AquaText,
  TransactionCopyableIdRow,
} from '../../../../components';
import { useTranslation, useUtils } from '../../../../services';
import { AquaTypography } from '../../../../theme/typography';
import { useAquaTheme } from '../../../../theme/theme';
import { forceLTRText } from '../../../../theme/rtl';
import { isSms4SatsTerminal } from '../../Sms4SatsInternalService';
import type { useSms4SatsOrder } from '../../hooks/useSms4SatsOrder';
import { isSms4SatsPaymentReleased } from '../orderDisplay';

export interface WaitingViewProps {
  order: Pick<
    ReturnType<typeof useSms4SatsOrder>,
    | 'activeOrder'
    | 'waitingData'
    | 'nowMs'
    | 'copyToClipboard'
    | 'amountDisplay'
    | 'amountFiatDisplay'
    | 'failureMessage'
    | 'canCancelOrder'
    | 'isCancellingOrder'
    | 'cancelOrder'
  >;
  onDone: () => void;
  onRetry: () => void;
}
export const WaitingView: React.FC<WaitingViewProps> = ({ order, onDone, onRetry }) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const { date } = useUtils();
  const active = order.activeOrder;
  if (!active) return null;
  const snapshot = active.snapshot;
  const ended = isSms4SatsTerminal(active) || !!active.archived;
  const code = order.waitingData.code;
  const failed = ended && snapshot.status !== 'completed';
  const rawNumber = snapshot.phoneNumber?.trim() || undefined;
  const compactNumber = rawNumber?.replace(/[ ()-]/g, '');
  const fullNumber =
    compactNumber && /^\+?[1-9]\d{5,14}$/.test(compactNumber)
      ? `+${compactNumber.replace(/^\+/, '')}`
      : rawNumber;
  const gettingNumber = !fullNumber;
  const countryName = fullNumber
    ? snapshot.countryName
    : active.country.id === 'auto'
    ? t('sms4satsAutoSelect')
    : active.country.name;
  const countryCallingCode = fullNumber ? snapshot.countryCallingCode : null;
  const nationalNumber =
    fullNumber && countryCallingCode && fullNumber.startsWith(countryCallingCode)
      ? fullNumber.slice(countryCallingCode.length)
      : null;
  const displayNumber = nationalNumber
    ? `${countryCallingCode} ${
        countryCallingCode === '+1'
          ? nationalNumber.replace(/^(\d{3})(\d{3})(\d{4})$/, '$1 $2 $3')
          : nationalNumber
      }`
    : fullNumber;
  // Wait for payment acceptance before displaying the SMS delivery countdown.
  const deadline =
    snapshot.status !== 'pending_payment' && snapshot.expiresAt
      ? Date.parse(snapshot.expiresAt)
      : null;
  const started = snapshot.paidAt ? Date.parse(snapshot.paidAt) : null;
  const cancelAt = snapshot.cancellation.availableAt
    ? Date.parse(snapshot.cancellation.availableAt)
    : null;
  const cancelTime =
    cancelAt !== null
      ? date.countdown(Math.ceil(Math.max(0, cancelAt - order.nowMs) / 1000), {
          zeroAsCountdown: true,
        })
      : '--:--';
  const cancellationCountdown = cancelAt !== null && cancelAt > order.nowMs;
  const releasing = ['cancelling', 'release_pending', 'expiring'].includes(snapshot.status);
  const cancellationInProgress = order.isCancellingOrder || releasing;
  const showHeadingProgress =
    !code &&
    !ended &&
    !cancellationInProgress &&
    (gettingNumber || deadline === null || deadline <= order.nowMs);
  const cancellationPending = cancellationInProgress;
  const row = (
    title: string,
    value: string,
    copy?: string,
    prominent = false,
    separator = true,
    showCopy = Boolean(copy),
  ) => {
    if (copy || showCopy)
      return (
        <TransactionCopyableIdRow
          title={title}
          id={copy ? forceLTRText(value) : value}
          contentStyle={{
            ...(prominent && copy ? AquaTypography.body1SemiBold : AquaTypography.body1),
            color: prominent && copy ? theme.colors.textPrimary : theme.colors.textSecondary,
          }}
          showSeparator={separator}
          showCopy={showCopy}
          onCopy={copy ? () => order.copyToClipboard(copy, title) : undefined}
        />
      );

    return (
      <AquaListItem
        title={title}
        contentWidget={<AquaText.body1 text={value} color={theme.colors.textSecondary} />}
        showSeparator={separator}
      />
    );
  };
  return (
    <View style={styles.container}>
      <View style={styles.heading}>
        <AquaText.h5SemiBold
          text={
            active.archived
              ? t('sms4satsTrackingStopped')
              : code
              ? t('sms4satsCodeReceived')
              : snapshot.status === 'cancelled'
              ? t('sms4satsOrderCancelled')
              : snapshot.status === 'completed'
              ? t('sms4satsOrderEnded')
              : failed
              ? t('sms4satsNoCodeReceived')
              : gettingNumber
              ? t('sms4satsGettingNumber')
              : t('sms4satsWaitingCode')
          }
        />
        {showHeadingProgress && <AquaIndefiniteProgressIndicator />}
      </View>
      {code ? (
        <AquaCard.surface borderRadius={8} style={styles.code}>
          <AquaText.body1SemiBold text={t('sms4satsVerificationCode')} />
          <View style={styles.codeValue}>
            <AquaText.h4Medium text={forceLTRText(code)} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('receiveAssetScreenCopyAddressButton')}
              onPress={() => order.copyToClipboard(code, t('sms4satsVerificationCode'))}
            >
              <AquaIcon.copy size={18} color={theme.colors.textTertiary} />
            </Pressable>
          </View>
        </AquaCard.surface>
      ) : active.archived ? (
        <AquaText.body2
          text={t('sms4satsArchiveOrderMessage')}
          color={theme.colors.textSecondary}
        />
      ) : failed ? (
        <AquaCountdown
          deadline={0}
          startedAt={null}
          now={order.nowMs}
          message={
            isSms4SatsPaymentReleased(active)
              ? t('sms4satsPaymentReleased', { amount: order.amountDisplay })
              : !active.paymentStarted && !snapshot.paidAt
              ? t('sms4satsOrderUnpaidEnded')
              : t('sms4satsHoldReleased')
          }
          showProgress={false}
        />
      ) : !ended && deadline === null ? (
        <AquaCountdown
          deadline={null}
          startedAt={null}
          now={order.nowMs}
          pendingText="20:00"
          message={t('sms4satsHoldNotice')}
          showProgress={false}
        />
      ) : ended || (deadline !== null && deadline <= order.nowMs) ? (
        <AquaCard.surface borderRadius={8} style={styles.status}>
          {!ended && deadline !== null && (
            <AquaText.body1SemiBold text={t('sms4satsCheckingOrderStatus')} textAlign="center" />
          )}
          <AquaText.body2Medium
            text={
              !ended
                ? t('sms4satsHoldNotice')
                : snapshot.status === 'completed'
                ? t('sms4satsOrderEnded')
                : t('sms4satsHoldReleased')
            }
            textAlign="center"
            color={theme.colors.textSecondary}
          />
        </AquaCard.surface>
      ) : (
        <AquaCountdown
          deadline={deadline}
          startedAt={started}
          now={order.nowMs}
          message={t('sms4satsHoldNotice')}
        />
      )}
      <AquaCard.surface borderRadius={8} style={styles.panel}>
        {row(
          t('sms4satsPhoneNumber'),
          displayNumber ?? (ended ? '—' : t('sms4satsGettingNumber')),
          fullNumber,
          true,
          true,
          !ended || Boolean(fullNumber),
        )}
        {row(t('service'), active.service.name)}
        {row(
          t('country'),
          `${countryName ?? '—'}${countryCallingCode ? ` (${countryCallingCode})` : ''}`,
        )}
        {row(t('orderId'), active.orderId, active.orderId)}
        <AquaListItem
          title={t('sms4satsPrice')}
          titleTrailingTextStyle={AquaTypography.body2}
          titleTrailing={order.amountDisplay}
          subtitleTrailing={order.amountFiatDisplay ?? undefined}
        />
      </AquaCard.surface>
      {(!ended || code) && (
        <AquaText.body2Medium
          text={
            code ? t('sms4satsUseCode', { service: active.service.name }) : t('sms4satsNumberOnce')
          }
          color={theme.colors.textSecondary}
          style={{ marginTop: 16 }}
        />
      )}
      {!ended && order.failureMessage && (
        <AquaText.caption1Medium
          text={order.failureMessage}
          color={theme.colors.accentWarning}
          style={{ marginTop: 16 }}
        />
      )}
      <View style={styles.spacer} />
      {active.archived || code || snapshot.status === 'completed' ? (
        <AquaButton.primary text={t('done')} onPress={onDone} />
      ) : ended ? (
        <AquaButton.primary text={t('tryAgain')} onPress={onRetry} />
      ) : (
        <AquaButton.secondary
          text={
            order.canCancelOrder
              ? t('cancel')
              : cancellationCountdown
              ? t('sms4satsCancelCountdown', { time: cancelTime })
              : t('sms4satsUnableToCancel')
          }
          disabled={!order.canCancelOrder || order.isCancellingOrder}
          isLoading={cancellationPending}
          onPress={order.cancelOrder}
        />
      )}
    </View>
  );
};
const styles = StyleSheet.create({
  container: { flex: 1 },
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 24,
  },
  code: { padding: 16 },
  status: { padding: 16, gap: 8, alignItems: 'center' },
  codeValue: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  panel: { marginTop: 16, overflow: 'hidden' },
  spacer: { flex: 1, minHeight: 24 },
});
