import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { AquaListItem } from '../ListItem/AquaListItem';
import { AquaAssetIcon } from '../Icon';
import { useBalance, useUtils, useExchangeRate } from '../../services';
import type { Asset, DisplayUnit, CurrencyCode } from '../../services';

export interface AssetDropdownProps {
  selectedAsset: Asset;
  assets: Asset[];
  onAssetSelect: (asset: Asset) => void;
  displayUnit?: DisplayUnit;
  currencyCode?: CurrencyCode;
}

const AssetDropdownItem: React.FC<{
  asset: Asset;
  isSelected: boolean;
  onPress: () => void;
  displayUnit?: DisplayUnit;
  currencyCode?: CurrencyCode;
}> = ({ asset, isSelected, onPress, displayUnit, currencyCode }) => {
  const balance = useBalance(asset);
  const { format, units } = useUtils();
  const { rate, satoshiToFiat } = useExchangeRate();

  const showFiatBalance = rate !== null && asset.hasFiatRate();
  const fiatAmount = showFiatBalance ? satoshiToFiat(balance) : 0;

  return (
    <AquaListItem
      title={asset.getDisplayName()}
      subtitle={units.getAssetUnitLabel(asset, displayUnit)}
      iconLeading={<AquaAssetIcon asset={asset} size={40} />}
      titleTrailing={format.crypto(balance, asset, displayUnit, { compactStablecoin: true })}
      subtitleTrailing={showFiatBalance ? format.fiat(fiatAmount, currencyCode) : ''}
      selected={isSelected}
      onTap={onPress}
    />
  );
};

export const AssetDropdown: React.FC<AssetDropdownProps> = ({
  selectedAsset,
  assets,
  onAssetSelect,
  displayUnit,
  currencyCode,
}) => {
  const { theme } = useAquaTheme();

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.surfacePrimary }]}>
      {assets.map(asset => (
        <AssetDropdownItem
          key={asset.id}
          asset={asset}
          isSelected={selectedAsset.id === asset.id}
          onPress={() => onAssetSelect(asset)}
          displayUnit={displayUnit}
          currencyCode={currencyCode}
        />
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: '100%',
    left: 0,
    right: 0,
    paddingVertical: 8,
    gap: 4,
    zIndex: 10,
    elevation: 10,
    borderRadius: 8,
  },
});
