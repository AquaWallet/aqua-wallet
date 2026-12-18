import type {
  NetworkInterface,
  WolletInterface,
  SignerInterface,
  ElectrumClientInterface,
  WolletDescriptorInterface,
  WalletTxOutInterface,
  PsetInterface,
  ChipSweepInput,
} from 'aqua-neo-lwk';

import { AssetLiquidId } from '../wallet/types';

export enum LwkNetworkType {
  MAINNET = 'mainnet',
  TESTNET = 'testnet',
}

export interface LwkInitStatus {
  isInitialized: boolean;
  isLoggedIn: boolean;
  /** Full scan, running on the native thread */
  isSyncing: boolean;
  error?: Error;
}

export interface LwkWalletState {
  network: LwkNetworkType;
  descriptor: string;
  openedFromDescriptor: boolean;
  lastSyncTime: number | null;
  hasSyncedOnce: boolean;
  balance: Map<AssetLiquidId, bigint> | null;
}

export interface UnblindedUtxo {
  txid: string;
  vout: number;
  assetId: string;
  /** Value in smallest unit */
  value: bigint;
  /** Asset blinding factor */
  assetBf: string;
  /** Value blinding factor */
  valueBf: string;
  address: string;
  /** Hex-encoded */
  scriptPubkey: string;
  /** Undefined if unconfirmed */
  height?: number;
}

export interface PsetSignOptions {
  finalize?: boolean;
}

export type ChipSweepBuildResult =
  | {
      kind: 'signed';
      txHex: string;
      txid: string;
      /** L-BTC sats, paid by this wallet */
      fee: number;
    }
  | { kind: 'insufficientFee' };

export type TaxiBuildResult =
  | {
      kind: 'signed';
      txHex: string;
      /** L-BTC sats, paid by the SideSwap server's input */
      networkFee: number;
      /** Smallest unit of the sent asset, paid to SideSwap */
      assetFee: number;
      /** Blinding factors of other parties' outputs: never log it */
      blindingData?: string;
    }
  | {
      kind: 'unapprovedSpend';
      assetId: string;
      /** What the build would take from the wallet, in the smallest unit of `assetId` */
      amount: number;
    };

export interface ChipSweepParams {
  chipKey: Uint8Array;
  inputs: ChipSweepInput[];
  recipient: string;
  walletId: string;
}

export interface ExplicitSendParams {
  address: string;
  /** Smallest unit of `assetId` */
  amount: number;
  assetId: string;
}

export interface ExplicitSendTx {
  txHex: string;
  txid: string;
  /** L-BTC sats, paid by this wallet */
  fee: number;
}

export interface LwkInternalState {
  network: NetworkInterface | null;
  wollet: WolletInterface | null;
  signer: SignerInterface | null;
  electrumClient: ElectrumClientInterface | null;
  descriptor: WolletDescriptorInterface | null;
  descriptorString: string | null;
  networkType: LwkNetworkType;
  isInitialized: boolean;
  isLoggedIn: boolean;
}

export interface LwkUpdate {
  status: LwkInitStatus;
  walletState: LwkWalletState | null;
}

export type {
  NetworkInterface,
  WolletInterface,
  SignerInterface,
  ElectrumClientInterface,
  WolletDescriptorInterface,
  WalletTxOutInterface,
  PsetInterface,
  ChipSweepInput,
};

export { AssetLiquidId };
