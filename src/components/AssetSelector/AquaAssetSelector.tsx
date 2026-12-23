import React, { useState, useCallback } from 'react';
import { View, StyleSheet, ScrollView, Animated, TouchableOpacity } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { AquaPrimitiveColors } from '../../theme/colors';
import { spacing } from '../../theme/spacing';
import { AquaAccountItem } from '../AccountItem/AquaAccountItem';
import { AquaAssetIcon } from '../Icon/AquaAssetIcon';
import { AquaText } from '../Text/AquaText';
import { useTranslation } from '../../services';
import { AssetMenuType, type AssetUiModel } from '../../services/wallet/types';
import type { AquaAssetSelectorProps } from './types';

export const AquaAssetSelector: React.FC<AquaAssetSelectorProps> = ({
  type,
  assets,
  onAssetSelected,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();

  const [expandedAssetIds, setExpandedAssetIds] = useState<Set<string>>(new Set());

  const handleParentTap = useCallback(
    (parentAsset: AssetUiModel, childAssets: AssetUiModel[]) => {
      if (childAssets.length > 0) {
        setExpandedAssetIds(prev => {
          const newSet = new Set(prev);
          const isExpanded = newSet.has(parentAsset.asset.id);
          if (isExpanded) {
            newSet.delete(parentAsset.asset.id);
            onAssetSelected?.(null);
          } else {
            newSet.add(parentAsset.asset.id);
            onAssetSelected?.(parentAsset.asset);
          }
          return newSet;
        });
      } else {
        setExpandedAssetIds(new Set());
        onAssetSelected?.(parentAsset.asset);
      }
    },
    [onAssetSelected],
  );

  const handleChildTap = useCallback(
    (childAsset: AssetUiModel) => {
      onAssetSelected?.(childAsset.asset);
    },
    [onAssetSelected],
  );

  // Hide balance for receive type
  const hideBalance = type !== AssetMenuType.SEND;

  const parentAssets = Array.from(assets.keys());

  return (
    <ScrollView
      style={styles.scrollView}
      contentContainerStyle={styles.scrollContent}
      showsVerticalScrollIndicator={false}
    >
      <View style={[styles.cardContainer, { backgroundColor: theme.colors.surfaceBackground }]}>
        {parentAssets.map(parentAsset => {
          const childAssets = assets.get(parentAsset) || [];
          const hasChildren = childAssets.length > 0;
          const isExpanded = expandedAssetIds.has(parentAsset.asset.id);

          let parentSubtitle = parentAsset.subtitle;
          if (hasChildren) {
            parentSubtitle = isExpanded ? '' : t('assetSelectorTapForOptions');
          }

          return (
            <View key={parentAsset.asset.id}>
              <AquaAccountItem
                asset={parentAsset.asset}
                assetName={parentAsset.name ?? parentAsset.asset.getDisplayName()}
                ticker={parentSubtitle}
                formattedBalance={parentAsset.formattedBalance || ''}
                formattedFiatBalance={parentAsset.formattedFiatBalance || ''}
                onTap={() => handleParentTap(parentAsset, childAssets)}
                hideBalance={hideBalance}
                selected={hasChildren && isExpanded}
                style={styles.row}
              />

              {hasChildren && (
                <ExpandableChildList
                  isExpanded={isExpanded}
                  childAssets={childAssets}
                  onChildTap={handleChildTap}
                  theme={theme}
                />
              )}
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
};

interface ExpandableChildListProps {
  isExpanded: boolean;
  childAssets: AssetUiModel[];
  onChildTap: (child: AssetUiModel) => void;
  theme: ReturnType<typeof useAquaTheme>['theme'];
}

const ExpandableChildList: React.FC<ExpandableChildListProps> = React.memo(
  ({ isExpanded, childAssets, onChildTap, theme }) => {
    const animatedHeight = React.useRef(new Animated.Value(0)).current;

    React.useEffect(() => {
      Animated.timing(animatedHeight, {
        toValue: isExpanded ? 1 : 0,
        duration: 250,
        useNativeDriver: false,
      }).start();
    }, [isExpanded, animatedHeight]);

    const maxHeight = childAssets.length * 64;

    return (
      <Animated.View
        style={{
          height: animatedHeight.interpolate({
            inputRange: [0, 1],
            outputRange: [0, maxHeight],
          }),
          overflow: 'hidden',
        }}
      >
        {childAssets.map((child, index) => (
          <ChildAssetListItem
            key={child.asset.id}
            asset={child}
            index={index}
            length={childAssets.length}
            onTap={onChildTap}
            theme={theme}
          />
        ))}
      </Animated.View>
    );
  },
);

ExpandableChildList.displayName = 'ExpandableChildList';

interface ChildAssetListItemProps {
  asset: AssetUiModel;
  index: number;
  length: number;
  onTap: (asset: AssetUiModel) => void;
  theme: ReturnType<typeof useAquaTheme>['theme'];
}

const ChildAssetListItem: React.FC<ChildAssetListItemProps> = React.memo(
  ({ asset, index, length, onTap, theme }) => {
    return (
      <TouchableOpacity
        style={[childStyles.container, { backgroundColor: theme.colors.surfacePrimary }]}
        onPress={() => onTap(asset)}
        activeOpacity={0.7}
      >
        <View style={childStyles.iconContainer}>
          <View
            style={[
              childStyles.connectingLine,
              {
                backgroundColor: index === 0 ? 'transparent' : AquaPrimitiveColors.gray100,
              },
            ]}
          />

          <View style={childStyles.iconWrapper}>
            <AquaAssetIcon asset={asset.asset} size={24} variant={'composite'} />
          </View>

          <View
            style={[
              childStyles.connectingLine,
              {
                backgroundColor: index === length - 1 ? 'transparent' : AquaPrimitiveColors.gray100,
              },
            ]}
          />
        </View>

        <View style={childStyles.infoContainer}>
          <View style={childStyles.nameRow}>
            <AquaText.body2SemiBold
              text={asset.name ?? asset.asset.getDisplayName()}
              style={{ color: theme.colors.textPrimary }}
              numberOfLines={1}
            />
            {asset.asset.tokenStandard && (
              <AquaText.caption2Medium
                text={`(${asset.asset.tokenStandard})`}
                style={{ color: theme.colors.textSecondary }}
              />
            )}
          </View>
          {asset.subtitle && (
            <>
              <AquaText.caption1Medium
                text={asset.subtitle}
                style={{ color: theme.colors.textSecondary }}
                numberOfLines={1}
              />
            </>
          )}
        </View>
      </TouchableOpacity>
    );
  },
);

ChildAssetListItem.displayName = 'ChildAssetListItem';

const childStyles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 48,
    paddingRight: 24,
    height: 64,
  },
  iconContainer: {
    width: 24,
    height: 64,
    alignItems: 'center',
  },
  connectingLine: {
    flex: 1,
    width: 1,
  },
  iconWrapper: {
    // Icon centered vertically, no extra margin needed
  },
  infoContainer: {
    flex: 1,
    marginLeft: 24,
    justifyContent: 'center',
    rowGap: spacing.xxs,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
});

const styles = StyleSheet.create({
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
  cardContainer: {
    borderRadius: 8,
    overflow: 'hidden',
    gap: 1,
  },
  row: {
    borderRadius: 0,
  },
});
