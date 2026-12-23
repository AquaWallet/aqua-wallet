import { useMemo } from 'react';
import { useWallet } from './useWallet';
import { useAppSettings } from '../../settings/hooks/useAppSettings';
import { compareAssetOrder, isAssetVisible, type AssetVisibility } from '../assetUtils';

export function useAssetVisibility(): AssetVisibility {
  const { heldAssetIds } = useWallet();
  const { assetPreferences } = useAppSettings();

  return useMemo(
    () => ({
      isVisible: asset => isAssetVisible(asset, assetPreferences, heldAssetIds),
      compareOrder: compareAssetOrder(assetPreferences),
    }),
    [assetPreferences, heldAssetIds],
  );
}
