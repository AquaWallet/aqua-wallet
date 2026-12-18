export { lwkService } from './LwkService';

export { LwkNetworkType } from './LwkTypes';
export type {
  LwkInitStatus,
  LwkWalletState,
  LwkUpdate,
  UnblindedUtxo,
  PsetSignOptions,
  ChipSweepBuildResult,
  ChipSweepInput,
  ChipSweepParams,
  TaxiBuildResult,
  ExplicitSendParams,
  ExplicitSendTx,
} from './LwkTypes';

export type {
  NetworkInterface,
  WolletInterface,
  SignerInterface,
  ElectrumClientInterface,
  WolletDescriptorInterface,
  WalletTxOutInterface,
  PsetInterface,
} from './LwkTypes';

export { AssetLiquidId } from './LwkTypes';

export {
  ELECTRUM_SERVERS,
  SIDESWAP_TAXI_FEE_USDT,
  LWK_DATABASE_DIR,
  DEFAULT_SYNC_INTERVAL_MS,
  MIN_SYNC_INTERVAL_MS,
  getElectrumConfig,
  getLbtcAssetId,
  getUsdtAssetId,
} from './LwkConfig';
export type { ElectrumConfig } from './LwkConfig';

export { LwkErrorType, LwkServiceError, wrapLwkError } from './LwkError';

export * from './useLwk';
