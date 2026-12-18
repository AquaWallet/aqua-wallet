import React, { useRef } from 'react';
import { View, StyleSheet, Pressable, ViewStyle } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';
import { AquaText } from '../Text/AquaText';
import { AquaTransactionIcon } from './AquaTransactionIcon';
import { AquaLinearProgressIndicator } from '../Progress/Progress';
import { CrossfadeSwitch, CrossfadeReveal } from '../Animated';
import { AquaAssetIcon } from '../Icon/AquaAssetIcon';
import { AquaIcon } from '../Icon';
import { TransactionType } from '../../services/transactions/types';
import { getTransactionTitle } from '../../services/transactions/transactionUtils';
import { Asset, useUtils, useTranslation } from '../../services';
import { FORCE_LTR_TEXT_STYLE } from '../../theme/rtl';

// Confirm choreography: the progress bar sweeps to 100% first (the "done" cue),
// THEN the title and status crossfade — content resolves before the row moves.
const CONFIRM_FILL_DURATION = 200;
const CONFIRM_FADE_DURATION = 300;

/**
 * Total duration of the in-row confirm transition (bar sweep + crossfade).
 * The transactions list waits this long before regrouping a confirmed row, so
 * the content fully resolves BEFORE the row slides into the confirmed group.
 */
export const CONFIRM_CONTENT_DURATION = CONFIRM_FILL_DURATION + CONFIRM_FADE_DURATION;

export interface AquaTransactionItemBaseProps {
  /** Transaction timestamp (milliseconds since epoch) */
  timestamp: number;
  amountCrypto: string;
  amountFiat: string;
  isPending?: boolean;
  isFailed?: boolean;
  iconAsset?: Asset;
  onTap?: () => void;
  style?: ViewStyle;
}

export interface SendTransactionProps extends AquaTransactionItemBaseProps {
  dcFundedAddress?: string;
  isTopUp?: boolean;
}

export interface ReceiveTransactionProps extends AquaTransactionItemBaseProps {
  isChipSweep?: boolean;
}

export interface SwapTransactionProps extends AquaTransactionItemBaseProps {
  fromAssetTicker: string;
  toAssetTicker: string;
}

type TransactionItemInternalProps = AquaTransactionItemBaseProps & {
  _type: TransactionType;
  _title?: string;
  _isRedeposit?: boolean;
  _isFee?: boolean;
  _isRefund?: boolean;
  /** Ticker of the asset the fee was paid for; when set, the title renders as "<ticker> Fee" instead of the generic "Fee" */
  _feeForAssetTicker?: string;
  _isInsufficientFunds?: boolean;
  _isTopUp?: boolean;
  _isChipSweep?: boolean;
};

const AquaTransactionItemInternal = React.memo<TransactionItemInternalProps>(
  ({
    timestamp,
    amountCrypto,
    amountFiat,
    isPending = false,
    isFailed = false,
    iconAsset,
    onTap,
    style,
    _type,
    _title,
    _isRedeposit = false,
    _isFee = false,
    _isRefund = false,
    _feeForAssetTicker,
    _isInsufficientFunds = false,
    _isTopUp = false,
    _isChipSweep = false,
  }) => {
    const { theme } = useAquaTheme();
    const { date } = useUtils();
    const { t } = useTranslation();

    const handlePress = () => {
      if (onTap) {
        setImmediate(() => {
          onTap();
        });
      }
    };

    // Both pending/confirmed titles render so they can crossfade "Sending" → "Sent".
    const getTitle = (pending: boolean): string => {
      if (_title) return _title;
      if (_isFee) {
        // "USDt Fee" when the delivered asset is known, otherwise a generic "Fee"
        return _feeForAssetTicker ? t('assetTxFeeLabel', { asset: _feeForAssetTicker }) : t('fee');
      }
      if (_isRedeposit) return t('transactionTypeRedeposit');
      if (_isRefund) return t('refund');

      switch (_type) {
        case TransactionType.SEND:
          if (pending && _isTopUp) return t('transactionTitleToppingUp');
          if (pending && !isFailed) return t('sending');
          return t('sent');
        case TransactionType.RECEIVE:
          // Delegated so the row and the detail header cannot disagree about a chip sweep; the other
          // cases stay here because the row's copy is deliberately shorter than the header's.
          return getTransactionTitle(t, TransactionType.RECEIVE, pending && !isFailed, {
            isChipSweep: _isChipSweep,
          });
        case TransactionType.SWAP:
          if (pending && !isFailed) return t('swapping');
          return t('swapped');
        case TransactionType.INSUFFICIENT_FUNDS:
          return t('insufficientFundsTitle');
        default:
          return t('transactionTitleDefault');
      }
    };

    const renderTitle = (pending: boolean) => {
      const title = getTitle(pending);

      if (_type === TransactionType.SWAP && _title && _title.includes('→')) {
        const parts = _title.split('→');
        if (parts.length === 2) {
          const from = parts[0].trim();
          const to = parts[1].trim();
          return (
            <View style={styles.swapTitleContainer}>
              <AquaText.body1SemiBold text={from} style={{ color: theme.colors.textPrimary }} />
              {AquaIcon.arrowRight({ size: 16, color: theme.colors.textSecondary })}
              <AquaText.body1SemiBold text={to} style={{ color: theme.colors.textPrimary }} />
            </View>
          );
        }
      }

      return <AquaText.body1SemiBold text={title} style={{ color: theme.colors.textPrimary }} />;
    };

    // Rows that were never pending skip the crossfade wrappers entirely — plain
    // title + timestamp, zero animation overhead. Once a row has been pending it
    // keeps the wrappers so the pending → confirmed crossfade can play.
    const everPendingRef = useRef(isPending);
    if (isPending) {
      everPendingRef.current = true;
    }
    const animateStatus = isPending || everPendingRef.current;

    // Computed even while pending: the timestamp node defines the status slot's
    // height, so blanking it while pending would jump the slot height right
    // before the crossfade.
    const statusText = isFailed
      ? t('failed')
      : _isInsufficientFunds
      ? t('insufficientFundsTitle')
      : date.timeAgo(timestamp);
    const statusColor =
      isFailed || _isInsufficientFunds ? theme.colors.accentDanger : theme.colors.textSecondary;

    const iconType: TransactionType =
      _type === TransactionType.INSUFFICIENT_FUNDS
        ? TransactionType.RECEIVE
        : _type === TransactionType.FEE || _type === TransactionType.REDEPOSIT
        ? TransactionType.SEND
        : _type;

    const iconHasAlert = isFailed || _isInsufficientFunds;

    return (
      <Pressable
        style={[styles.card, { backgroundColor: theme.colors.surfacePrimary }, style]}
        onPress={handlePress}
        disabled={!onTap}
        android_ripple={{
          color: theme.colors.surfaceSecondary,
          borderless: false,
        }}
      >
        {({ pressed }) => (
          <View style={[styles.content, pressed && { opacity: 0.7 }]}>
            <AquaTransactionIcon type={iconType} size={40} isFailed={iconHasAlert} />

            <View style={{ width: 16 }} />

            <View style={styles.infoContainer}>
              <View style={styles.titleRow}>
                {animateStatus ? (
                  <CrossfadeSwitch
                    showFirst={isPending}
                    first={renderTitle(true)}
                    second={renderTitle(false)}
                    duration={CONFIRM_FADE_DURATION}
                    delay={CONFIRM_FILL_DURATION}
                  />
                ) : (
                  renderTitle(false)
                )}
                <View style={{ width: 8 }} />
                {iconAsset && <AquaAssetIcon asset={iconAsset} size={18} />}
              </View>

              {/* Bar sweeps to 100% first, then crossfades to the timestamp —
                  which stays mounted throughout so it never restarts. */}
              {animateStatus ? (
                <CrossfadeReveal
                  active={isPending}
                  duration={CONFIRM_FADE_DURATION}
                  delay={CONFIRM_FILL_DURATION}
                  from={
                    <View style={{ width: 72 }}>
                      <AquaLinearProgressIndicator
                        barDuration={2000}
                        intervalDuration={0}
                        completing={!isPending}
                      />
                    </View>
                  }
                  to={<AquaText.body2Medium text={statusText} style={{ color: statusColor }} />}
                />
              ) : (
                <AquaText.body2Medium text={statusText} style={{ color: statusColor }} />
              )}
            </View>

            <View style={{ width: 16 }} />

            <View
              style={[
                styles.amountContainer,
                _isInsufficientFunds && styles.amountContainerCentered,
              ]}
            >
              {_isInsufficientFunds ? (
                <View
                  style={[
                    styles.insufficientFundsButton,
                    { backgroundColor: theme.colors.surfaceSecondary },
                  ]}
                >
                  <AquaText.body2SemiBold
                    text={t('transactionAddFunds')}
                    style={{ color: theme.colors.textPrimary }}
                    maxLines={1}
                  />
                </View>
              ) : (
                <>
                  <AquaText.body1SemiBold
                    text={amountCrypto}
                    style={{
                      color: theme.colors.textPrimary,
                      textAlign: 'right',
                      ...FORCE_LTR_TEXT_STYLE,
                    }}
                  />
                  {amountFiat && (
                    <>
                      <AquaText.body2Medium
                        text={amountFiat}
                        style={{
                          color: theme.colors.textSecondary,
                          textAlign: 'right',
                          ...FORCE_LTR_TEXT_STYLE,
                        }}
                      />
                    </>
                  )}
                </>
              )}
            </View>
          </View>
        )}
      </Pressable>
    );
  },
);

AquaTransactionItemInternal.displayName = 'AquaTransactionItemInternal';

export const AquaTransactionItem = {
  send: (props: SendTransactionProps) => (
    <AquaTransactionItemInternal
      {...props}
      _type={TransactionType.SEND}
      _title={props.dcFundedAddress}
      _isTopUp={props.isTopUp}
    />
  ),

  receive: (props: ReceiveTransactionProps) => (
    <AquaTransactionItemInternal
      {...props}
      _type={TransactionType.RECEIVE}
      _isChipSweep={props.isChipSweep}
    />
  ),

  refund: (props: AquaTransactionItemBaseProps) => (
    <AquaTransactionItemInternal {...props} _type={TransactionType.RECEIVE} _isRefund={true} />
  ),

  swap: (props: SwapTransactionProps) => (
    <AquaTransactionItemInternal
      {...props}
      _type={TransactionType.SWAP}
      _title={`${props.fromAssetTicker} → ${props.toAssetTicker}`}
    />
  ),

  redeposit: (props: AquaTransactionItemBaseProps) => (
    <AquaTransactionItemInternal
      {...props}
      _type={TransactionType.REDEPOSIT}
      _isRedeposit={true}
      isPending={false}
      isFailed={false}
    />
  ),

  fee: (props: AquaTransactionItemBaseProps & { feeForAssetTicker?: string }) => (
    <AquaTransactionItemInternal
      {...props}
      _type={TransactionType.FEE}
      _isFee={true}
      _feeForAssetTicker={props.feeForAssetTicker}
    />
  ),

  insufficientFunds: (props: AquaTransactionItemBaseProps) => (
    <AquaTransactionItemInternal
      {...props}
      _type={TransactionType.INSUFFICIENT_FUNDS}
      _isInsufficientFunds={true}
      isPending={false}
      isFailed={false}
    />
  ),
};

const styles = StyleSheet.create({
  card: {
    // ContinuousRectangleBorder (no border radius)
    overflow: 'hidden',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 16,
  },
  infoContainer: {
    flex: 1,
    justifyContent: 'center',
    rowGap: spacing.xs,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  swapTitleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  amountContainer: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    rowGap: spacing.xs,
  },
  amountContainerCentered: {
    alignSelf: 'center',
  },
  insufficientFundsButton: {
    minWidth: 100,
    height: 34,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
