import React, { useCallback, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import { RouteProp, useFocusEffect, useRoute } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  AquaAddressRow,
  AquaButton,
  AquaListItem,
  AquaModalSheet,
  AquaSkeleton,
  AquaText,
  AquaTopAppBar,
  useAquaToast,
} from '../../components';
import { AquaIcon } from '../../components/Icon';
import { AquaAssetIcon } from '../../components/Icon/AquaAssetIcon';
import ChipIllustration from '../../assets/pokerchip.svg';
import { useLaunchUrl } from '../../hooks';
import { Routes, useAppNavigation } from '../../navigation';
import type { RootStackParamList } from '../../navigation/types';
import {
  useApp,
  useErrorMessage,
  useExchangeRate,
  FeatureFlagKeys,
  useFeatureFlags,
  useTranslation,
  useUtils,
} from '../../services';
import { useSweepKey } from '../../contexts';
import {
  useChipBalance,
  useChipSweepReadiness,
  type ChipSweepBlocker,
} from '../../services/pokerchip';
import { useWalletSettings } from '../../services/settings/hooks';
import { blockExplorerAddressUrl } from '../../services/settings/types';
import { useAquaTheme } from '../../theme/theme';

const CHIP_ILLUSTRATION_SIZE = 160;
// The SVG's inner disc is 48/160 of the artwork; the asset mark fills it.
const CHIP_ASSET_ICON_SIZE = 48;

export const PokerchipBalanceScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.POKERCHIP_BALANCE>>();
  const { t } = useTranslation();
  const { format } = useUtils();
  const { rate, satoshiToFiat } = useExchangeRate();
  const { formatError, formatErrorDetail } = useErrorMessage();
  const { showToast } = useAquaToast();
  const { flags } = useFeatureFlags();
  const { currentWallet } = useApp();
  const { blockExplorer } = useWalletSettings(currentWallet?.id ?? '');
  const { has: hasSweepKey, clear: clearSweepKey } = useSweepKey();
  const [showPeelWarning, setShowPeelWarning] = useState(false);

  const { address } = route.params;
  const { chip, error, canRetry, isLoading, reread } = useChipBalance(address);
  const blocker = useChipSweepReadiness(chip);
  // Back from the sweep, the amount on screen predates it and the sweep may have landed, so the
  // chip is read again before anything is offered.
  const sweepOpened = useRef(false);

  const handleCopy = (value: string) => {
    Clipboard.setString(value);
    showToast(t('copiedToClipboard'));
  };

  const sweepOffered =
    (flags[FeatureFlagKeys.bitcoinChipSweepEnabled] ?? false) &&
    chip !== undefined &&
    chip.amount > 0;
  const canSweep = sweepOffered && blocker === undefined;

  const blockerReason = (cause: ChipSweepBlocker): string => {
    switch (cause.kind) {
      case 'unsupportedAddress':
        return t('bitcoinChipSweepUnsupportedAddress');
      case 'liquidUnavailable':
        return t('bitcoinChipSweepLiquidUnavailable');
      case 'needsFeeFunds':
        return t('bitcoinChipSweepNeedsFeeFunds', {
          amount: format.crypto(cause.required, cause.feeAsset, undefined, { withTicker: true }),
        });
    }
  };

  // The scanner hands the key back through the context and pops; picking it up here keeps
  // the key out of navigation params.
  useFocusEffect(
    useCallback(() => {
      if (sweepOpened.current) {
        sweepOpened.current = false;
        // Nothing is offered on the old read; this effect runs again once the new one lands.
        reread();
        return;
      }
      if (isLoading || !hasSweepKey()) return;
      // Re-checked rather than assumed from the button that started the scan: this is the
      // only place that opens the sweep, so the gate has to hold here too.
      if (canSweep && chip) {
        sweepOpened.current = true;
        navigation.navigate(Routes.POKERCHIP_SWEEP, { chip });
      } else {
        // Only the sweep screen takes the key out of the context; one it will not get would
        // stay there, unzeroed, until the next key replaced it.
        clearSweepKey();
      }
    }, [canSweep, chip, clearSweepKey, hasSweepKey, isLoading, navigation, reread]),
  );

  const openExplorer = useLaunchUrl(
    chip ? blockExplorerAddressUrl(blockExplorer, chip.address, chip.chain) : undefined,
  );

  const closeToLanding = () => navigation.popTo(Routes.POKERCHIP);

  const modalActions = canRetry
    ? {
        primaryButtonText: t('tryAgain'),
        onPrimaryButtonPress: reread,
        secondaryButtonText: t('close'),
        onSecondaryButtonPress: closeToLanding,
      }
    : { primaryButtonText: t('close'), onPrimaryButtonPress: closeToLanding };

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar
        title={t('bitcoinChip')}
        onBackPressed={() => navigation.goBack()}
        onClose={closeToLanding}
      />

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.illustration}>
          <ChipIllustration
            width={CHIP_ILLUSTRATION_SIZE}
            height={CHIP_ILLUSTRATION_SIZE}
            color={theme.colors.textSecondary}
          />
          {chip && (
            <AquaAssetIcon
              asset={chip.asset}
              size={CHIP_ASSET_ICON_SIZE}
              style={styles.illustrationAsset}
            />
          )}
        </View>

        {chip ? (
          <View style={[styles.card, theme.boxShadow]}>
            <AquaListItem
              title={t('balance')}
              titleTrailing={format.crypto(chip.amount, chip.asset, undefined, {
                withTicker: true,
                compactStablecoin: true,
              })}
              titleTrailingColor={theme.colors.textPrimary}
              subtitleTrailing={
                rate !== null && chip.asset.hasFiatRate()
                  ? format.fiat(satoshiToFiat(chip.amount))
                  : undefined
              }
              iconLeading={<AquaAssetIcon asset={chip.asset} size={24} />}
              backgroundColor={theme.colors.surfacePrimary}
            />
            <View style={[styles.addressRow, { backgroundColor: theme.colors.surfacePrimary }]}>
              <AquaAddressRow
                address={chip.address}
                onCopy={handleCopy}
                copyAccessibilityLabel={t('addressListCopyAddress')}
              />
            </View>
            <AquaListItem
              title={t('viewInExplorer')}
              titleColor={theme.colors.accentBrand}
              iconTrailing={AquaIcon.externalLink({ size: 18, color: theme.colors.accentBrand })}
              onTap={openExplorer}
              backgroundColor={theme.colors.surfacePrimary}
            />
          </View>
        ) : isLoading ? (
          <AquaSkeleton.Group>
            <View style={styles.card}>
              <View style={[styles.skeletonRow, { backgroundColor: theme.colors.surfacePrimary }]}>
                <AquaSkeleton.Circle size={24} />
                <AquaSkeleton.Text width={72} />
                <View style={styles.skeletonSpacer} />
                <AquaSkeleton.Text width={104} />
              </View>
              <View style={[styles.skeletonRow, { backgroundColor: theme.colors.surfacePrimary }]}>
                <AquaSkeleton.Text lines={2} lastLineWidth="72%" />
              </View>
            </View>
          </AquaSkeleton.Group>
        ) : null}
      </ScrollView>

      <View style={styles.ctas}>
        {sweepOffered && blocker && (
          <AquaText.caption1
            text={blockerReason(blocker)}
            color={theme.colors.textSecondary}
            textAlign="center"
          />
        )}
        {canSweep && chip.otherOutputs > 0 && (
          <AquaText.caption1
            text={t('bitcoinChipSweepLeavesFunds')}
            color={theme.colors.accentDanger}
            textAlign="center"
          />
        )}
        {canSweep && (
          <AquaButton.primary
            text={t('bitcoinChipSweepToWallet')}
            onPress={() => setShowPeelWarning(true)}
          />
        )}
        <AquaButton.secondary text={t('close')} onPress={closeToLanding} />
      </View>

      {showPeelWarning && canSweep && (
        <AquaModalSheet
          visible
          onClose={() => setShowPeelWarning(false)}
          title={t('bitcoinChipPeelWarningTitle')}
          message={t('bitcoinChipPeelWarningMessage')}
          icon={<AquaIcon.warning color={theme.colors.textInverse} size={24} />}
          iconVariant="warning"
          primaryButtonText={t('proceed')}
          onPrimaryButtonPress={() => {
            setShowPeelWarning(false);
            navigation.navigate(Routes.QR_SCANNER, {
              source: 'chipKey',
              chipAddress: chip.address,
            });
          }}
          secondaryButtonText={t('cancel')}
          onSecondaryButtonPress={() => setShowPeelWarning(false)}
        />
      )}

      {error !== undefined && (
        <AquaModalSheet
          visible
          onClose={closeToLanding}
          title={t('pokerChipBalanceError')}
          message={formatError(error)}
          expandableDetails={formatErrorDetail(error)}
          icon={<AquaIcon.warning color={theme.colors.textInverse} size={24} />}
          iconVariant="warning"
          {...modalActions}
        />
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    alignItems: 'center',
    gap: 24,
    padding: 16,
  },
  illustration: {
    width: CHIP_ILLUSTRATION_SIZE,
    height: CHIP_ILLUSTRATION_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  illustrationAsset: {
    position: 'absolute',
  },
  card: {
    width: '100%',
    borderRadius: 8,
    overflow: 'hidden',
    gap: 1,
  },
  addressRow: {
    flexDirection: 'row',
    padding: 16,
  },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    padding: 16,
  },
  skeletonSpacer: {
    flex: 1,
  },
  ctas: {
    gap: 16,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 32,
  },
});
