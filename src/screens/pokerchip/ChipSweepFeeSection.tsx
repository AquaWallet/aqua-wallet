import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AquaCard, AquaListItem, AquaSkeleton, AquaText } from '../../components';
import { AquaIcon } from '../../components/Icon';
import { RetryErrorCard } from '../../components/send/RetryErrorCard';
import { SendFeeSection } from '../../components/send/SendFeeSection';
import { Routes, useAppNavigation } from '../../navigation';
import {
  feeForRate,
  useErrorMessage,
  useTranslation,
  useUtils,
  type FeeChoice,
} from '../../services';
import {
  ChipSweepInsufficientFeeError,
  sweepLeavesSpendable,
  type ChipBalance,
  type ChipSweepFeeChoice,
  type ChipSweepFeeState,
} from '../../services/pokerchip';
import { useAquaTheme } from '../../theme/theme';

interface ChipSweepFeeSectionProps {
  chip: ChipBalance;
  fee: ChipSweepFeeState;
  locked: boolean;
}

const ChosenFeeSection: React.FC<ChipSweepFeeSectionProps & { choice: ChipSweepFeeChoice }> = ({
  chip,
  fee,
  choice,
  locked,
}) => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const { format } = useUtils();
  const [customFeeLeavesDust, setCustomFeeLeavesDust] = useState(false);
  const { quote: feeQuote, vsize } = choice;

  const handleCustomFee = () => {
    const minFeeRate = feeQuote.quote?.minCustomFeeRate;
    if (minFeeRate == null) return;
    navigation.navigate(Routes.CUSTOM_FEE, {
      minFeeRate,
      transactionVsize: vsize,
      onSelectFee: feeRate => {
        const custom = feeForRate(feeRate, vsize);
        const leavesDust = !sweepLeavesSpendable(chip.amount, custom);
        // Silently keeping the old fee here looks identical to accepting the new one.
        setCustomFeeLeavesDust(leavesDust);
        if (!leavesDust) feeQuote.selectFeeChoice({ kind: 'custom', feeRate });
      },
    });
  };

  const selectTile = (feeChoice: FeeChoice) => {
    setCustomFeeLeavesDust(false);
    feeQuote.selectFeeChoice(feeChoice);
  };

  // SendFeeSection renders nothing for a Bitcoin fee shortfall, which would take the custom-fee
  // escape hatch with it, and a rate below Standard is exactly what a nearly-empty chip needs.
  const noAffordableFee =
    feeQuote.quote !== null &&
    feeQuote.quote.options.length === 0 &&
    feeQuote.error?.kind === 'insufficientFee';

  return (
    <>
      {fee.status === 'estimating' ? (
        <>
          <View style={styles.gap} />
          <AquaSkeleton.Box width="100%" height={96} borderRadius={8} />
        </>
      ) : noAffordableFee ? (
        <>
          <View style={styles.gap} />
          <AquaCard.surface borderRadius={8} elevation={0}>
            <AquaListItem
              title={t('bitcoinChipNoAffordableFee')}
              subtitle={t('bitcoinChipNoAffordableFeeHint')}
              subtitleMaxLines={3}
            />
            <AquaListItem
              title={t('sendAssetReviewScreenConfirmCustomFeeButton')}
              titleTrailing={
                fee.feeAmount !== undefined ? format.crypto(fee.feeAmount, fee.feeAsset) : undefined
              }
              iconTrailing={AquaIcon.chevronRight({
                size: 18,
                color: theme.colors.textSecondary,
              })}
              onTap={locked ? undefined : handleCustomFee}
            />
          </AquaCard.surface>
        </>
      ) : (
        <SendFeeSection
          fee={{
            status: feeQuote.status,
            quote: feeQuote.quote,
            error: feeQuote.error,
            selectedFee: feeQuote.selectedFee,
            selectFeeChoice: locked ? () => undefined : selectTile,
          }}
          onRetry={fee.retry}
          // Without a handler SendFeeTiles drops the custom button and the selected-custom card,
          // and the fee being signed must stay on screen.
          onCustomFeePress={locked ? () => undefined : handleCustomFee}
        />
      )}

      {customFeeLeavesDust && (
        <AquaText.caption1
          text={t('bitcoinChipFeeLeavesDust')}
          color={theme.colors.accentDanger}
          style={styles.problem}
        />
      )}
    </>
  );
};

const FixedFeeSection: React.FC<Omit<ChipSweepFeeSectionProps, 'chip'>> = ({ fee, locked }) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const { format } = useUtils();
  const { formatError } = useErrorMessage();
  const { problem } = fee;

  if (problem) {
    switch (problem.kind) {
      case 'syncing':
        return (
          <AquaText.caption1
            text={t('bitcoinChipSweepSyncing')}
            color={theme.colors.textSecondary}
            style={styles.problem}
          />
        );
      case 'insufficientFee':
        return (
          <AquaText.caption1
            text={formatError(new ChipSweepInsufficientFeeError())}
            color={theme.colors.accentDanger}
            style={styles.problem}
          />
        );
      case 'estimateFailed':
        return (
          <RetryErrorCard
            title={t('feeEstimationFailed')}
            message={formatError(problem.cause)}
            onRetry={locked ? undefined : fee.retry}
            style={styles.retryCard}
          />
        );
      default: {
        const _exhaustive: never = problem;
        return _exhaustive;
      }
    }
  }

  if (fee.feeAmount !== undefined) {
    return (
      <>
        <View style={styles.gap} />
        <AquaCard.surface borderRadius={8} elevation={0}>
          <AquaListItem
            title={t('networkFee')}
            titleTrailing={format.crypto(fee.feeAmount, fee.feeAsset, undefined, {
              withTicker: true,
            })}
            subtitle={t('bitcoinChipSweepFeeFromWallet')}
          />
        </AquaCard.surface>
      </>
    );
  }

  if (fee.status === 'estimating') {
    return (
      <>
        <View style={styles.gap} />
        <AquaSkeleton.Box width="100%" height={56} borderRadius={8} />
      </>
    );
  }

  return null;
};

export const ChipSweepFeeSection: React.FC<ChipSweepFeeSectionProps> = ({ chip, fee, locked }) =>
  fee.choice ? (
    <ChosenFeeSection chip={chip} fee={fee} choice={fee.choice} locked={locked} />
  ) : (
    <FixedFeeSection fee={fee} locked={locked} />
  );

const styles = StyleSheet.create({
  gap: {
    height: 16,
  },
  problem: {
    marginTop: 12,
  },
  retryCard: {
    marginTop: 16,
  },
});
