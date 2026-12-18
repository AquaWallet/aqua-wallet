import React, { useCallback, useMemo } from 'react';
import { View, StyleSheet, type Animated } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAquaTheme } from '../../theme/theme';
import {
  AQUA_TOP_APP_BAR_CONTENT_TOP,
  AquaTopAppBar,
  AquaManageAssetsItem,
  DraggableRow,
} from '../../components';
import { useAppNavigation } from '../../navigation';
import {
  useWallet,
  useAppSettings,
  AppSettingKeys,
  useTranslation,
  isAssetEnabled,
  type Asset,
  type AssetPreferences,
} from '../../services';
import { useAnimatedDraggableList, useDragHandlePanHandlers } from '../../hooks';
import { logger } from '../../utils/logger';

const LOG_TAG = 'ManageAssetsScreen';
const ITEM_HEIGHT = 73; // 72px row content (40px icon + 16px ×2 padding) + 1px gap below

const decodeAssetOrder = (pref: { order: number } | undefined, fallback: number): number => {
  if (!pref || pref.order === -1) return fallback;
  if (pref.order < -1) return Math.abs(pref.order) - 1;
  return pref.order;
};

interface DraggableAssetItemProps {
  asset: Asset;
  isDragging: boolean;
  enabled: boolean;
  pos: Animated.Value;
  onDragStart: (assetId: string) => void;
  onDragMove: (dy: number) => void;
  onDragRelease: () => void;
  onToggle: (assetId: string, enabled: boolean) => void;
}

const DraggableAssetItem: React.FC<DraggableAssetItemProps> = React.memo(
  ({ asset, isDragging, enabled, pos, onDragStart, onDragMove, onDragRelease, onToggle }) => {
    const panHandlers = useDragHandlePanHandlers(asset.id, onDragStart, onDragMove, onDragRelease);

    return (
      <DraggableRow pos={pos} itemHeight={ITEM_HEIGHT} isDragging={isDragging}>
        <AquaManageAssetsItem
          asset={asset}
          title={asset.getHomeDisplayName()}
          subtitle={asset.getSubtitle()}
          value={enabled}
          toggleable={asset.isRemovable()}
          onChange={value => onToggle(asset.id, value)}
          panHandlers={panHandlers}
        />
      </DraggableRow>
    );
  },
);

export const ManageAssetsScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const { assets } = useWallet();
  const { assetPreferences, setValue } = useAppSettings();

  const isAssetVisible = useCallback(
    (asset: Asset): boolean => isAssetEnabled(asset, assetPreferences),
    [assetPreferences],
  );

  const optionalAssets = useMemo(() => assets.filter(a => !a.isBTC()), [assets]);

  const sortAssetOrder = useCallback(
    (a: Asset, b: Asset): number =>
      decodeAssetOrder(assetPreferences[a.id], a.order) -
      decodeAssetOrder(assetPreferences[b.id], b.order),
    [assetPreferences],
  );

  const computedVisualOrder = useMemo(() => {
    return [...optionalAssets].sort(sortAssetOrder).map(a => a.id);
  }, [optionalAssets, sortAssetOrder]);

  const slotByAssetId = useMemo(() => {
    const map: Record<string, number> = {};
    computedVisualOrder.forEach((id, slot) => {
      map[id] = slot;
    });
    return map;
  }, [computedVisualOrder]);

  const handleToggleAsset = useCallback(
    async (assetId: string, enabled: boolean) => {
      const updated: AssetPreferences = { ...assetPreferences };
      const asset = assets.find(a => a.id === assetId);

      // Ensure non-removable assets have explicit order when first pref is set
      if (Object.keys(assetPreferences).length === 0) {
        assets
          .filter(a => !a.isBTC() && !a.isRemovable() && a.id !== assetId)
          .sort((a, b) => a.order - b.order)
          .forEach((a, i) => {
            if (!updated[a.id]) {
              updated[a.id] = { order: i + 1 };
            }
          });
      }

      if (enabled) {
        const position = decodeAssetOrder(updated[assetId], asset?.order ?? 1);
        updated[assetId] = { order: position };
      } else {
        const pref = updated[assetId];
        const position = pref && pref.order > 0 ? pref.order : asset?.order ?? 1;
        updated[assetId] = { order: -(position + 1) };
      }

      try {
        await setValue(AppSettingKeys.assetPreferences, JSON.stringify(updated));
        logger.log(LOG_TAG, `Asset ${assetId} ${enabled ? 'shown' : 'hidden'}`);
      } catch (error) {
        logger.error(LOG_TAG, 'Failed to persist assetPreferences', error);
      }
    },
    [assetPreferences, assets, setValue],
  );

  const persistOrder = useCallback(
    async (orderedAssets: Asset[]) => {
      const updated: AssetPreferences = {};
      let position = 1;

      for (const a of orderedAssets) {
        if (isAssetVisible(a)) {
          updated[a.id] = { order: position++ };
        } else {
          updated[a.id] = { order: -(position++ + 1) };
        }
      }

      try {
        await setValue(AppSettingKeys.assetPreferences, JSON.stringify(updated));
        logger.log(LOG_TAG, 'Asset order persisted');
      } catch (error) {
        logger.error(LOG_TAG, 'Failed to persist assetPreferences', error);
      }
    },
    [setValue, isAssetVisible],
  );

  const { draggingItemId, ensurePos, onDragStart, onDragMove, onDragRelease } =
    useAnimatedDraggableList({
      items: optionalAssets,
      itemHeight: ITEM_HEIGHT,
      slotByItemId: slotByAssetId,
      onRelease: persistOrder,
    });

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar title={t('manageAssets')} onBackPressed={() => navigation.goBack()} />

      <View style={styles.content}>
        <View
          style={[
            styles.listContainer,
            {
              backgroundColor: theme.colors.surfaceBackground,
              ...theme.boxShadow,
              height: optionalAssets.length * ITEM_HEIGHT,
            },
          ]}
        >
          {optionalAssets.map(asset => {
            const slot = slotByAssetId[asset.id] ?? 0;
            const pos = ensurePos(asset.id, slot);
            return (
              <DraggableAssetItem
                key={asset.id}
                asset={asset}
                isDragging={asset.id === draggingItemId}
                enabled={isAssetVisible(asset)}
                pos={pos}
                onDragStart={onDragStart}
                onDragMove={onDragMove}
                onDragRelease={onDragRelease}
                onToggle={handleToggleAsset}
              />
            );
          })}
        </View>
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: AQUA_TOP_APP_BAR_CONTENT_TOP,
    paddingBottom: 16,
  },
  listContainer: {
    borderRadius: 8,
    overflow: 'hidden',
  },
});
