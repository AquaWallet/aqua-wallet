import { useCallback, useMemo } from 'react';
import { useWallet } from './useWallet';
import { useAssetVisibility } from './useAssetVisibility';
import { buildMenuAssetList } from '../assetUtils';
import { buildAssetStructure } from '../menuAssetStructure';
import { useUtils } from '../../utils/useUtils';
import { AssetMenuType, type Asset, type AssetUiModel } from '../types';

interface UseMenuAssetsResult {
  sendAssets: Map<AssetUiModel, AssetUiModel[]>;
  receiveAssets: Map<AssetUiModel, AssetUiModel[]>;
}

/**
 * Core assets (BTC, L-BTC, Lightning, USDt group) plus the regional assets the wallet shows,
 * reactive to wallet updates and asset preference changes.
 */
export const useMenuAssets = (): UseMenuAssetsResult => {
  const { displayUnit, currency } = useUtils();
  // `assets` identity changes on every wallet event — that's what refreshes the memos below
  const { assets, getBalance } = useWallet();
  const visibility = useAssetVisibility();

  const menuAssets = useMemo(() => buildMenuAssetList(assets, visibility), [assets, visibility]);

  const balance = useCallback((asset: Asset) => getBalance(asset).displayBalance, [getBalance]);

  const sendAssets = useMemo(
    () => buildAssetStructure(AssetMenuType.SEND, displayUnit, currency, menuAssets, balance),
    [displayUnit, currency, menuAssets, balance],
  );

  const receiveAssets = useMemo(
    () => buildAssetStructure(AssetMenuType.RECEIVE, displayUnit, currency, menuAssets, balance),
    [displayUnit, currency, menuAssets, balance],
  );

  return { sendAssets, receiveAssets };
};
