import React, { useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AquaButton, AquaText, AquaTextField, AquaTopAppBar } from '../../components';
import { useAppNavigation } from '../../navigation';
import {
  Asset,
  AssetId,
  DisplayUnit,
  getLbtcAssetId,
  getUsdtAssetId,
  useErrorMessage,
  useLwk,
  useTranslation,
  useUtils,
} from '../../services';
import { normalizeChipScan } from '../../services/pokerchip';
import { useAquaTheme } from '../../theme/theme';

const DEV_STRINGS = {
  addressLabel: 'Chip address (ex1...)',
  fundUsdt: 'Fund 1 L-USDt',
  fundSats: 'Fund 1,000 L-sats',
  funded: 'Funding transaction',
} as const;

type Outcome = { kind: 'funded'; txid: string } | { kind: 'failed'; message: string };

export const LiquidTestChipScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const { units } = useUtils();
  const { formatErrorWithDetail } = useErrorMessage();
  const { walletState, buildExplicitSendTx, broadcastTransaction } = useLwk();

  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | undefined>();

  const chipAddress = normalizeChipScan(address);

  const perform = async (action: () => Promise<Outcome>): Promise<void> => {
    setBusy(true);
    setOutcome(undefined);
    try {
      setOutcome(await action());
    } catch (error) {
      setOutcome({ kind: 'failed', message: formatErrorWithDetail(error) });
    } finally {
      setBusy(false);
    }
  };

  const handleAddressChange = (text: string) => {
    setAddress(text);
    setOutcome(undefined);
  };

  const fund = (assetId: string, amount: number) =>
    perform(async () => {
      const { txHex } = await buildExplicitSendTx({ address: chipAddress, amount, assetId });
      return { kind: 'funded', txid: await broadcastTransaction(txHex) };
    });

  const handleFundUsdt = () => {
    if (!walletState) return;
    void fund(
      getUsdtAssetId(walletState.network),
      units.convertToSmallestUnit(1, Asset.fromId(AssetId.USDT_LIQUID)),
    );
  };

  const handleFundSats = () => {
    if (!walletState) return;
    void fund(
      getLbtcAssetId(walletState.network),
      units.convertToSmallestUnit(1000, Asset.fromId(AssetId.LBTC), DisplayUnit.Sats),
    );
  };

  const canFund = !busy && chipAddress !== '' && walletState !== null;

  const outcomeText = (current: Outcome): string => {
    switch (current.kind) {
      case 'funded':
        return `${DEV_STRINGS.funded}: ${current.txid}`;
      case 'failed':
        return current.message;
    }
  };
  const outcomeIsProblem = outcome?.kind === 'failed';

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar
        title={t('experimentalLiquidTestChip')}
        onBackPressed={() => navigation.goBack()}
      />

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <AquaTextField
          label={DEV_STRINGS.addressLabel}
          value={address}
          onChangeText={handleAddressChange}
          debounceTime={0}
          autoCapitalize="none"
          autoCorrect={false}
          enabled={!busy}
        />

        <AquaButton.secondary
          text={DEV_STRINGS.fundUsdt}
          onPress={handleFundUsdt}
          disabled={!canFund}
          style={styles.button}
        />
        <AquaButton.secondary
          text={DEV_STRINGS.fundSats}
          onPress={handleFundSats}
          disabled={!canFund}
          style={styles.button}
        />

        {outcome && (
          <AquaText.caption1
            text={outcomeText(outcome)}
            color={outcomeIsProblem ? theme.colors.accentDanger : theme.colors.accentSuccess}
            style={styles.section}
            selectable
          />
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    padding: 16,
  },
  button: {
    marginTop: 12,
  },
  section: {
    marginTop: 16,
  },
});
