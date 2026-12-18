import { Asset, AssetId } from '../../src/services/wallet/types';

export const btcAsset = Asset.fromId(AssetId.BTC);
export const lbtcAsset = Asset.fromId(AssetId.LBTC);
export const lightningAsset = Asset.fromId(AssetId.LIGHTNING);
export const usdtAsset = Asset.fromId(AssetId.USDT_LIQUID);
