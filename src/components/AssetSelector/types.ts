import type { Asset, AssetUiModel, AssetMenuType } from '../../services/wallet/types';

export interface AquaAssetSelectorProps {
  type: AssetMenuType;
  /** Assets map: parent -> children */
  assets: Map<AssetUiModel, AssetUiModel[]>;
  onAssetSelected?: (asset: Asset | null) => void;
}
