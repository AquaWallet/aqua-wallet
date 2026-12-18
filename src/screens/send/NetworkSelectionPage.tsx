import React from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAquaTheme } from '../../theme/theme';
import { AquaAssetIcon } from '../../components/Icon/AquaAssetIcon';
import { AquaIcon } from '../../components/Icon/AquaIcon';
import { AquaListItem } from '../../components/ListItem/AquaListItem';
import { AssetId, Asset } from '../../services';

export interface NetworkSelectionPageProps {
  ambiguousAssets: AssetId[];
  onNetworkSelected: (assetId: AssetId) => void;
}

export const NetworkSelectionPage: React.FC<NetworkSelectionPageProps> = ({
  ambiguousAssets,
  onNetworkSelected,
}) => {
  const { theme } = useAquaTheme();

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View
          style={[
            styles.listContainer,
            { backgroundColor: theme.colors.surfacePrimary, ...theme.boxShadow },
          ]}
        >
          {ambiguousAssets.map((assetId, index) => {
            const asset = Asset.fromId(assetId);
            return (
              <AquaListItem
                key={assetId}
                iconLeading={<AquaAssetIcon asset={asset} size={32} />}
                title={asset.name}
                subtitle={asset.tokenStandard ?? asset.ticker}
                iconTrailing={
                  <AquaIcon.chevronForward size={18} color={theme.colors.textSecondary} />
                }
                onTap={() => onNetworkSelected(assetId)}
                showSeparator={index < ambiguousAssets.length - 1}
              />
            );
          })}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 16,
    paddingVertical: 24,
  },
  listContainer: {
    borderRadius: 8,
    overflow: 'hidden',
  },
});
