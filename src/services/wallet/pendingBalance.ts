/**
 * Balance arithmetic for in-flight (broadcast but not yet indexed) spends.
 *
 * GDK applies the two halves of an own send at different times, by design. Its
 * Electrum backend adds a broadcast tx's inputs to a `recent_spent_utxos` set
 * immediately; `get_unspent_outputs` skips those outpoints and `get_balance` is a
 * sum over it, so the spend is deducted with no network round trip. The wallet's
 * own change output, by contrast, is credited only once sync has observed the tx
 * (and on Liquid unblinded it). A balance read inside that window is short by
 * exactly the change. The inverse also exists: a tx broadcast outside the session
 * (SideSwap Taxi via LWK) leaves GDK reporting a stale-high balance until it
 * notices the tx.
 *
 * GDK exposes no API for applying an own transaction locally, so the correction is
 * derived here instead, as a pure function of observable state: which of the spend's
 * outpoints GDK still holds, and whether its change has appeared. Retirement is
 * intrinsic — once GDK's UTXO set reflects the tx, the correction is empty.
 */

import { Asset, AssetId, feeAssetIdFor } from './types';
import type { GdkUtxo } from '../gdk/models/GdkConfig';
import { logger } from '../../utils/logger';

const LOG_TAG = 'PendingBalance';

/** Zero entries are never stored. */
export type AssetAmounts = Partial<Record<AssetId, number>>;

export interface Outpoint {
  txHash: string;
  vout: number;
}

/** A broadcast spend awaiting GDK's UTXO set catching up with it. */
export interface PendingSpend {
  txHash: string;
  /** Per-asset debits (amount + fee attribution). Always non-negative. */
  outflow: AssetAmounts;
  /**
   * Change expected back per asset once GDK indexes the tx. May carry a
   * negative entry when a replacement (RBF) shrinks an already-credited
   * change output by the extra fee.
   */
  change: AssetAmounts;
  /** Used to detect whether GDK knows the tx yet. */
  spentOutpoints: Outpoint[];
}

/**
 * GDK's UTXO set reduced to the questions the arithmetic asks, built once per fetch
 * so a refresh never re-walks the raw UTXO array.
 */
export interface UtxoSnapshot {
  /** Every outpoint GDK currently holds, as `txHash:vout`. */
  outpoints: ReadonlySet<string>;
  /** Per `txHash:assetId`, how much GDK holds in outputs of that tx. */
  credited: ReadonlyMap<string, number>;
  /**
   * The spends this snapshot was fetched for. A spend outside it may live on a
   * network the snapshot never queried, so absence proves nothing about it.
   */
  covers: ReadonlySet<string>;
}

export function buildUtxoSnapshot(
  utxos: Iterable<{ txHash: string; vout: number; assetId: AssetId; amount: number }>,
  covers: Iterable<string>,
): UtxoSnapshot {
  const outpoints = new Set<string>();
  const credited = new Map<string, number>();
  for (const utxo of utxos) {
    outpoints.add(`${utxo.txHash}:${utxo.vout}`);
    const key = `${utxo.txHash}:${utxo.assetId}`;
    credited.set(key, (credited.get(key) ?? 0) + utxo.amount);
  }
  return { outpoints, credited, covers: new Set(covers) };
}

/** Per-asset sum. Entries that net to zero are dropped. */
function addAmounts(a: AssetAmounts, b: AssetAmounts): AssetAmounts {
  const sum: AssetAmounts = { ...a };
  for (const [assetId, amount] of Object.entries(b) as [AssetId, number][]) {
    const next = (sum[assetId] ?? 0) + amount;
    if (next === 0) delete sum[assetId];
    else sum[assetId] = next;
  }
  return sum;
}

/**
 * Per-asset debits of a single broadcast. A plain L-USDt send debits two assets — the
 * amount from L-USDt and the fee from L-BTC — so this cannot collapse to one asset.
 */
export function computeOutflow(params: {
  asset: Asset;
  amount: number;
  feeAmount?: number;
  feeInAsset?: boolean;
}): AssetAmounts {
  const outflow: AssetAmounts = {};

  const debit = (id: AssetId, value: number | undefined) => {
    if (!value || value <= 0) return;
    outflow[id] = (outflow[id] ?? 0) + value;
  };

  debit(params.asset.id, params.amount);
  debit(feeAssetIdFor(params.asset, params.feeInAsset), params.feeAmount);

  return outflow;
}

/**
 * Expected change per asset: GDK's change_amount when present, else derived per asset
 * as inputs − outflow (change_amount is GDK-version dependent; the inputs carry the
 * same answer). Both sources are filtered to the wallet's enabled assets.
 */
export function deriveChange(params: {
  asset: Asset;
  outflow: AssetAmounts;
  changeAmount: Record<string, number> | undefined;
  inputs: readonly GdkUtxo[];
  enabledAssets: ReadonlySet<AssetId>;
}): AssetAmounts {
  const { asset, outflow, changeAmount, inputs, enabledAssets } = params;
  const change: AssetAmounts = {};

  for (const [liquidId, amountBack] of Object.entries(changeAmount ?? {})) {
    const changeAsset = Asset.fromLiquidId(liquidId);
    if (amountBack > 0 && enabledAssets.has(changeAsset.id)) change[changeAsset.id] = amountBack;
  }
  if (Object.keys(change).length > 0 || inputs.length === 0) return change;

  const inputSums: AssetAmounts = {};
  for (const input of inputs) {
    // GDK omits asset_id on Bitcoin, where BTC is the only possibility. On Liquid it
    // always carries one, so a missing one is a malformed input, not a Bitcoin one —
    // attributing it to BTC would invent a credit in an asset whose network the UTXO
    // snapshot never queries, so nothing could ever retire it.
    if (!input.asset_id && asset.isLiquidNetwork()) {
      logger.warn(LOG_TAG, 'Malformed transaction input: no asset_id on Liquid — skipped');
      continue;
    }
    const id = input.asset_id ? Asset.fromLiquidId(input.asset_id).id : AssetId.BTC;
    if (!enabledAssets.has(id)) continue;
    inputSums[id] = (inputSums[id] ?? 0) + input.satoshi;
  }
  for (const [id, inputSum] of Object.entries(inputSums) as [AssetId, number][]) {
    const amountBack = inputSum - (outflow[id] ?? 0);
    if (amountBack > 0) change[id] = amountBack;
  }
  return change;
}

/**
 * The display correction one spend contributes, per asset.
 *
 * - GDK still holds the spend's inputs (or there is no snapshot of the current
 *   balance generation): it has not applied the tx, so subtract the outflow.
 * - The inputs are gone: GDK debited them, so credit any change whose output
 *   has not surfaced yet.
 * - Inputs gone and change surfaced: empty — the spend has settled.
 */
function correctionFor(spend: PendingSpend, snapshot: UtxoSnapshot | null): AssetAmounts {
  const correction: AssetAmounts = {};

  // Absence only proves the tx was applied if the snapshot covers this spend and
  // there was something to look for — an empty outpoint list proves nothing.
  const knowsSpend =
    snapshot !== null &&
    snapshot.covers.has(spend.txHash) &&
    spend.spentOutpoints.length > 0 &&
    !spend.spentOutpoints.some(o => snapshot.outpoints.has(`${o.txHash}:${o.vout}`));

  const source = knowsSpend ? spend.change : spend.outflow;
  const sign = knowsSpend ? 1 : -1;

  for (const [assetId, amount] of Object.entries(source) as [AssetId, number][]) {
    if (amount === 0) continue;

    // Quantitative for a credit: a self-send or redeposit puts other outputs of this
    // tx in the set, so "any output exists" would credit the change too early. A
    // negative entry (an RBF shrinking already-credited change) has no amount to
    // reach — it clears as soon as the replacement shows up at all.
    const landed = snapshot?.credited.get(`${spend.txHash}:${assetId}`) ?? 0;
    const settled = amount > 0 ? landed >= amount : landed > 0;
    if (knowsSpend && settled) continue;

    correction[assetId] = sign * amount;
  }

  return correction;
}

/** Sum of every pending spend's correction. Assets that net to zero are omitted. */
export function computeCorrections(
  pending: readonly PendingSpend[],
  snapshot: UtxoSnapshot | null,
): AssetAmounts {
  return pending.reduce<AssetAmounts>(
    (total, spend) => addAmounts(total, correctionFor(spend, snapshot)),
    {},
  );
}

/** True once GDK's UTXO set reflects the spend — its correction is empty forever. */
export function isSpendSettled(spend: PendingSpend, snapshot: UtxoSnapshot): boolean {
  return Object.keys(correctionFor(spend, snapshot)).length === 0;
}
