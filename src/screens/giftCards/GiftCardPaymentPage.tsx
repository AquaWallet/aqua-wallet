import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { AquaAssetSelector } from '../../components/AssetSelector';
import {
  Asset,
  type AssetId,
  AssetMenuType,
  buildAssetStructure,
  useUtils,
  useWallet,
} from '../../services';
import { spacing } from '../../theme';

export interface GiftCardPaymentPageProps {
  payableAssetIds: AssetId[];
  onAssetSelected: (asset: Asset | null) => void;
}

export const GiftCardPaymentPage: React.FC<GiftCardPaymentPageProps> = ({
  payableAssetIds,
  onAssetSelected,
}) => {
  const { assets: walletAssets, getBalance } = useWallet();
  const { displayUnit, currency } = useUtils();

  const payableAssets = useMemo(
    () =>
      buildAssetStructure(
        AssetMenuType.SEND,
        displayUnit,
        currency,
        payableAssetIds.map(id => walletAssets.find(a => a.id === id) ?? Asset.fromId(id)),
        asset => getBalance(asset).displayBalance,
      ),
    [walletAssets, payableAssetIds, getBalance, displayUnit, currency],
  );

  return (
    <View style={styles.container}>
      <AquaAssetSelector
        type={AssetMenuType.SEND}
        assets={payableAssets}
        onAssetSelected={onAssetSelected}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: spacing.m1,
  },
});
