import { LwkNetworkType } from './LwkTypes';
import { AssetLiquidId, TESTNET_LIQUID_ASSET_IDS } from '../wallet/types';

export interface ElectrumConfig {
  url: string;
  tls: boolean;
  validateDomain: boolean;
}

export const ELECTRUM_SERVERS: Record<LwkNetworkType, ElectrumConfig> = {
  [LwkNetworkType.MAINNET]: {
    url: 'elements-mainnet.blockstream.info:50002',
    tls: true,
    validateDomain: true,
  },
  [LwkNetworkType.TESTNET]: {
    url: 'elements-testnet.blockstream.info:50002',
    tls: true,
    validateDomain: true,
  },
};

/**
 * SideSwap Taxi fixed fee, in L-USDt smallest units (0.04 USDt = 4,000,000).
 * The server also charges a small network-fee equivalent on top; the
 * exact total is returned by the native call as `assetFee`.
 *
 * Note: the SideSwap payjoin *endpoint* URL is chosen inside the native
 * `sideswap_payjoin` crate (from the wallet's network), so there is no base-URL config here.
 */
export const SIDESWAP_TAXI_FEE_USDT = 4_000_000;

export const LWK_DATABASE_DIR = 'lwk';

export const DEFAULT_SYNC_INTERVAL_MS = 30_000;

export const MIN_SYNC_INTERVAL_MS = 10_000;

export function getElectrumConfig(networkType: LwkNetworkType): ElectrumConfig {
  return ELECTRUM_SERVERS[networkType];
}

export function getLbtcAssetId(networkType: LwkNetworkType): string {
  return networkType === LwkNetworkType.MAINNET
    ? AssetLiquidId.LBTC
    : TESTNET_LIQUID_ASSET_IDS.LBTC;
}

export function getUsdtAssetId(networkType: LwkNetworkType): AssetLiquidId {
  return networkType === LwkNetworkType.MAINNET
    ? AssetLiquidId.USDt
    : // Testnet ids aren't enum members yet (see AssetLiquidId TODO); cast until merged.
      (TESTNET_LIQUID_ASSET_IDS.USDt as AssetLiquidId);
}
