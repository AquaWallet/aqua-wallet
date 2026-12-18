import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { useRoute, type RouteProp } from '@react-navigation/native';
import { Routes, type RootStackParamList } from '../../navigation/types';
import { useAppNavigation } from '../../navigation';
import {
  Asset,
  AssetId,
  canSwap,
  getDefaultSwapPair,
  getDefaultSwapReceive,
  getSwapPairsFor,
  isSwapAssetVisible,
  sortByWalletOrder,
  useWallet,
  WALLET_ASSET_IDS,
  type AssetPreferences,
} from '../../services';
import { logger } from '../../utils/logger';

const LOG_TAG = 'SwapAssetSelection';

/**
 * Candidate deliver (from) assets, in display order. Filtered per render by
 * isSwapAssetVisible: regional assets (DePix/EURx) appear only when region-enabled AND listed
 * by SideSwap, and MEX stays hidden via HIDDEN_SWAP_ASSETS until liquidity is confirmed.
 * Note: Lightning is NOT included - Lightning swaps via Boltz are a separate flow.
 */
const SWAP_DELIVER_CANDIDATES: Asset[] = WALLET_ASSET_IDS.map(id => Asset.fromId(id));

export interface SwapPairChange {
  deliverChanged: boolean;
}

interface UseSwapAssetSelectionOptions {
  assetPreferences: AssetPreferences;
  sideSwapAssetIds: Set<string> | null;
  onPairChanged: (change: SwapPairChange) => void;
}

export function useSwapAssetSelection({
  assetPreferences,
  sideSwapAssetIds,
  onPairChanged,
}: UseSwapAssetSelectionOptions) {
  const navigation = useAppNavigation();
  const { getBalance, isLoading: balancesLoading } = useWallet();

  // Predicate for the deliver/receive lists: region/manage-assets enablement intersected with
  // the SideSwap `assets` registry (see isSwapAssetVisible).
  const isVisible = useCallback(
    (asset: Asset) => isSwapAssetVisible(asset, assetPreferences, sideSwapAssetIds),
    [assetPreferences, sideSwapAssetIds],
  );
  const deliverAssets = useMemo(() => SWAP_DELIVER_CANDIDATES.filter(isVisible), [isVisible]);
  // Visible receive options for a deliver asset — single source for the memo below and the
  // deliver-select handler (which needs the list for a not-yet-applied deliver asset).
  const getVisibleReceiveAssets = useCallback(
    (deliver: Asset) => getSwapPairsFor(deliver).filter(isVisible),
    [isVisible],
  );
  const defaultPair = getDefaultSwapPair(
    sortByWalletOrder(deliverAssets, assetPreferences),
    getVisibleReceiveAssets,
    asset => getBalance(asset).spendable,
  );

  // Seeded from optional preselect params, then cleared so
  // returning to the tab doesn't override the user's later choice.
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.HOME>>();
  const [deliverAsset, setDeliverAsset] = useState<Asset>(() =>
    route.params?.swapDeliverAssetId != null
      ? Asset.fromId(route.params.swapDeliverAssetId)
      : defaultPair.deliver,
  );
  const [receiveAsset, setReceiveAsset] = useState<Asset>(() => {
    if (route.params?.swapReceiveAssetId != null) {
      return Asset.fromId(route.params.swapReceiveAssetId);
    }
    if (route.params?.swapDeliverAssetId != null) {
      return getDefaultSwapReceive(getVisibleReceiveAssets(deliverAsset));
    }
    return defaultPair.receive;
  });

  // Balances and the SideSwap registry (which gates DePix/EURx) can arrive after mount, so the
  // default keeps following them until both are in — unless a preselect or the user chose first.
  const defaultLockedRef = useRef(
    route.params?.swapDeliverAssetId != null || route.params?.swapReceiveAssetId != null,
  );
  const lockDefaultPair = useCallback(() => {
    defaultLockedRef.current = true;
  }, []);
  const defaultInputsSettled = !balancesLoading && sideSwapAssetIds !== null;
  const defaultDeliverId = defaultPair.deliver.id;
  const defaultReceiveId = defaultPair.receive.id;
  useEffect(() => {
    if (defaultLockedRef.current) return;
    if (deliverAsset.id !== defaultDeliverId || receiveAsset.id !== defaultReceiveId) {
      onPairChanged({ deliverChanged: deliverAsset.id !== defaultDeliverId });
      setDeliverAsset(Asset.fromId(defaultDeliverId));
      setReceiveAsset(Asset.fromId(defaultReceiveId));
    }
    if (defaultInputsSettled) {
      defaultLockedRef.current = true;
    }
  }, [
    defaultDeliverId,
    defaultReceiveId,
    defaultInputsSettled,
    deliverAsset.id,
    receiveAsset.id,
    onPairChanged,
  ]);

  useEffect(() => {
    const { swapDeliverAssetId, swapReceiveAssetId, swapAmount } = route.params ?? {};
    if (swapDeliverAssetId == null && swapReceiveAssetId == null && swapAmount == null) {
      return;
    }
    navigation.setParams({
      swapDeliverAssetId: undefined,
      swapReceiveAssetId: undefined,
      swapAmount: undefined,
    });
  }, [route.params, navigation]);

  const [expandedDropdown, setExpandedDropdown] = useState<'deliver' | 'receive' | null>(null);

  const availableReceiveAssets = useMemo(
    () => getVisibleReceiveAssets(deliverAsset),
    [deliverAsset, getVisibleReceiveAssets],
  );

  const handleToggleDeliverDropdown = useCallback(() => {
    lockDefaultPair();
    setExpandedDropdown(prev => (prev === 'deliver' ? null : 'deliver'));
  }, [lockDefaultPair]);

  const handleToggleReceiveDropdown = useCallback(() => {
    lockDefaultPair();
    setExpandedDropdown(prev => (prev === 'receive' ? null : 'receive'));
  }, [lockDefaultPair]);

  const closeDropdown = useCallback(() => {
    setExpandedDropdown(null);
  }, []);

  const handleSwitchAssets = useCallback(() => {
    lockDefaultPair();
    setExpandedDropdown(null);
    const reverseAllowed = getVisibleReceiveAssets(receiveAsset).some(
      a => a.id === deliverAsset.id,
    );
    if (canSwap(receiveAsset, deliverAsset) && isVisible(receiveAsset) && reverseAllowed) {
      onPairChanged({ deliverChanged: true });
      setDeliverAsset(receiveAsset);
      setReceiveAsset(deliverAsset);
    } else {
      logger.warn(LOG_TAG, 'Cannot switch - reverse swap pair not supported or hidden');
    }
  }, [
    deliverAsset,
    receiveAsset,
    isVisible,
    getVisibleReceiveAssets,
    onPairChanged,
    lockDefaultPair,
  ]);

  const handleDeliverAssetSelect = useCallback(
    (asset: Asset) => {
      lockDefaultPair();
      onPairChanged({ deliverChanged: true });

      // A selectable deliver always has >= 1 visible target (a core asset), so [0] is defined;
      // fall back to L-BTC defensively so receiveAsset never becomes null.
      const newReceiveAsset = getVisibleReceiveAssets(asset)[0] ?? Asset.fromId(AssetId.LBTC);

      setDeliverAsset(asset);
      setReceiveAsset(newReceiveAsset);
      setExpandedDropdown(null);
    },
    [getVisibleReceiveAssets, onPairChanged, lockDefaultPair],
  );

  const handleReceiveAssetSelect = useCallback(
    (asset: Asset) => {
      lockDefaultPair();
      onPairChanged({ deliverChanged: false });
      setReceiveAsset(asset);
      setExpandedDropdown(null);
    },
    [onPairChanged, lockDefaultPair],
  );

  return {
    deliverAsset,
    receiveAsset,
    deliverAssets,
    availableReceiveAssets,
    isVisible,
    expandedDropdown,
    handleToggleDeliverDropdown,
    handleToggleReceiveDropdown,
    closeDropdown,
    handleSwitchAssets,
    handleDeliverAssetSelect,
    handleReceiveAssetSelect,
    lockDefaultPair,
  };
}
