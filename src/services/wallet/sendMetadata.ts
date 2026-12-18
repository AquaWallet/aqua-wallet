/** Kept out of WalletService so it is testable without the GDK/LWK native graph. */

import { TransactionMetadataType, type FiatRateSnapshot } from '../transactions/types';
import type { SwapOrder } from '../swap/types';
import { Asset, AssetId } from './types';

export interface SendMetadataParams {
  txHash: string;
  asset: Asset;
  note?: string;
  snapshot?: FiatRateSnapshot;
  txType?: TransactionMetadataType;
  /** Exact address the user entered/scanned — preserved verbatim (e.g. Liquid confidential form). */
  receiveAddress?: string;
  assetFee?: string;
  /** Blinding factors of other parties' outputs: never log it */
  blindingData?: string;
}

/** Keyed by the on-chain L-BTC lockup hash — the only id the tx list can match. */
export function buildLightningSendMetadata(
  executedOrder: Pick<SwapOrder, 'txHash'>,
  snapshot?: FiatRateSnapshot,
  note?: string,
): SendMetadataParams | null {
  const { txHash } = executedOrder;
  if (!txHash || (!snapshot && !note)) return null;

  return {
    txHash,
    asset: Asset.fromId(AssetId.LBTC),
    snapshot,
    note,
    txType: TransactionMetadataType.SUBMARINE_SWAP,
  };
}
