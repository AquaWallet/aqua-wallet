/**
 * Builds an asset's transaction list in phases: GDK rows are mapped synchronously, then enriched
 * asynchronously from SwapOrder/TransactionMetadata (keyed by txHash) and merged chronologically
 * with ghost pending rows from useGhostSwapTransactions/useGhostSendTransactions.
 *
 * - Enrichment can reclassify a SEND/RECEIVE pair as PEG or ATOMIC_SWAP, and for
 *   Lightning/cross-chain swaps replaces on-chain confirmation-based pending/failed
 *   state with the SwapOrder's own status.
 * - As a side effect, for peg orders only, writes the real settleAmount back to swapOrderStorage
 *   once GDK reports the actual RECEIVE-leg amount (Lightning/cross-chain orders are untouched).
 */
import { useMemo, useState, useEffect, useRef } from 'react';
import { Asset, AssetId, feeAssetIdFor } from '../../wallet/types';
import type { GdkTransaction } from '../../gdk/models/GdkTransaction';
import { GdkTransactionType } from '../../gdk/models/GdkTransaction';
import { useExchangeRate } from '../../price/hooks/useExchangeRate';
import { exchangeRateService } from '../../price/ExchangeRateService';
import type { ExchangeRateData } from '../../price/exchangeTypes';
import { useUtils } from '../../utils/useUtils';
import { useWallet } from '../../wallet/hooks/useWallet';
import { useApp } from '../../useApp';
import { utilsService } from '../../utils/UtilsService';
import { DisplayUnit } from '../../utils/units';
import {
  TransactionMetadataType,
  TransactionType,
  type FeePurpose,
  type Transaction,
} from '../types';
import { appendStoredBlindingData, blindingRun, getFeeRowAsset } from '../transactionUtils';
import { CurrencyCode } from '../../utils/types';
import { swapOrderStorage, SwapOrderStatus } from '../../swap/SwapOrderStorage';
import { SwapType } from '../../swap/types';
import { getOrderProviderName, isSwapOrderFailed } from '../../swap/swapOrderUtils';
import { swapFeeBreakdownFromOrder } from '../../swap/swapFeeBreakdown';
import { lnSendTotalFee } from '../../swap/lightning/LnSwapTypes';
import { SwapOrder } from '../../database/models/SwapOrder';
import { transactionMetadataStorage } from '../TransactionMetadataStorage';
import { REQUIRED_CONFIRMATIONS } from '../types';
import type { TransactionMetadata } from '../../database/models/TransactionMetadata';
import { useGhostSwapTransactions } from './useGhostSwapTransactions';
import { useGhostSendTransactions } from './useGhostSendTransactions';
import {
  formatTransactionFee,
  formatTransactionFiat,
  fiatRateSnapshotFromRaw,
  transactionSignMode,
} from '../displayUtils';
import type { SignMode } from '../../utils/format';
import { logger } from '../../../utils/logger';

const LOG_TAG = 'useTransactions';

function computeBlindingUrl(gdkTx: GdkTransaction, asset: Asset): string | undefined {
  if (!asset.isLiquidNetwork()) {
    return undefined;
  }

  const blindingStrings: string[] = [];

  for (const inOut of [...(gdkTx.inputs ?? []), ...(gdkTx.outputs ?? [])]) {
    const { satoshi, asset_id, amountblinder, assetblinder } = inOut;
    if (satoshi !== undefined && asset_id && amountblinder && assetblinder) {
      blindingStrings.push(blindingRun(satoshi, asset_id, amountblinder, assetblinder));
    }
  }

  if (blindingStrings.length === 0) {
    return undefined;
  }

  return `${gdkTx.txhash}#blinded=${blindingStrings.join(',')}`;
}

/** Who a swap's SEND leg paid, in place of the swap's own deposit address GDK sees. */
function swapSendRecipient(order: SwapOrder): string | undefined {
  switch (order.swapType) {
    case SwapType.CROSS_CHAIN_SWAP:
      return order.settleAddress;
    case SwapType.LIGHTNING_SWAP:
      return order.lnurlSource || order.invoice;
    default:
      return undefined;
  }
}

function formatSettleAmount(
  order: SwapOrder,
  toAsset: Asset,
  displayUnit: DisplayUnit,
  currency: CurrencyCode,
  sign: SignMode = 'never',
): { amount: number; formatted: string } | null {
  const settleSats = Number(order.settleAmount);
  if (isNaN(settleSats) || settleSats <= 0) return null;
  const formatted = utilsService.format.crypto(settleSats, toAsset, displayUnit, currency, {
    sign,
  });
  return { amount: settleSats, formatted };
}

/**
 * Map a single GDK transaction to UI transaction format
 *
 * Stores both raw sats and pre-formatted strings. Raw sats enable signed
 * formatting in consumers; pre-formatted strings are used everywhere else.
 */
function mapTransaction(
  gdkTx: GdkTransaction,
  asset: Asset,
  feeAsset: Asset,
  currentBlockHeight: number,
  displayUnit: DisplayUnit,
  rate: ExchangeRateData | null,
): Transaction {
  const assetLiquidId = asset.toLiquidId();
  // Raw sats from GDK (already signed — negative for outgoing)
  const amount = gdkTx.satoshi?.[assetLiquidId] || 0;

  let type = TransactionType.RECEIVE;
  let feeForAsset: Asset | undefined;
  let feePurpose: FeePurpose | undefined;
  const feeRow = getFeeRowAsset(gdkTx, asset);
  const feeRowAsset = feeRow ? Asset.fromLiquidId(feeRow.liquidAssetId) : undefined;
  if (feeRow && feeRowAsset && !feeRowAsset.isUnknown()) {
    type = TransactionType.FEE;
    feeForAsset = feeRowAsset;
    feePurpose = feeRow.purpose;
  } else if (gdkTx.type === GdkTransactionType.OUTGOING) type = TransactionType.SEND;
  else if (gdkTx.type === GdkTransactionType.REDEPOSIT) type = TransactionType.REDEPOSIT;
  else if (gdkTx.type === GdkTransactionType.SWAP) type = TransactionType.SWAP;

  const currency = rate?.currency ?? CurrencyCode.USD;
  const sign = transactionSignMode(type);
  const amountFormatted = utilsService.format.crypto(amount, asset, displayUnit, currency, {
    sign,
  });
  const amountCompactFormatted = utilsService.format.crypto(amount, asset, displayUnit, currency, {
    sign,
    compactStablecoin: true,
  });

  const fiatAmountFormatted = formatTransactionFiat(amount, asset, rate, { sign });
  const fiatAmountUnsignedFormatted = formatTransactionFiat(amount, asset, rate, {
    sign: 'never',
  });

  const fee = gdkTx.fee || 0;
  const feeAmount = fee > 0 ? fee : undefined;
  const feeFormatted =
    fee > 0
      ? utilsService.format.crypto(fee, feeAsset, displayUnit, currency, { withTicker: true })
      : undefined;

  // Fee fiat - fee is always in L-BTC/BTC sats
  let feeFiatFormatted: string | undefined;
  if (fee > 0 && rate) {
    const feeFiatAmount = exchangeRateService.satoshiToFiat(fee);
    feeFiatFormatted = utilsService.format.fiat(feeFiatAmount, rate.currency);
  }

  const receiveAddress = gdkTx.outputs?.[0]?.address;

  // Recipient gets: raw sats + formatted (amount - fee for send transactions).
  // Only valid when fee is paid in the same asset as the transaction (BTC/L-BTC).
  // L-USDT and other Liquid non-BTC assets pay fees in L-BTC — subtraction would mix units.
  // Cross-chain / Lightning / peg cases are handled in the enrichment pass below using SwapOrder.
  let recipientGetsAmount: number | undefined;
  let recipientGetsFormatted: string | undefined;
  let recipientGetsTicker: string | undefined;
  if (type === TransactionType.SEND && fee > 0 && asset.isBtcLike()) {
    recipientGetsAmount = Math.abs(amount) - fee;
    recipientGetsFormatted = utilsService.format.crypto(
      recipientGetsAmount,
      asset,
      displayUnit,
      currency,
    );
    recipientGetsTicker = utilsService.units.getAssetUnitLabel(asset, displayUnit);
  }

  const blindingUrl = computeBlindingUrl(gdkTx, asset);

  // Calculate confirmations
  // - Not mined yet (txBlockHeight === 0) → 0 (pending).
  // - Mined but the block-height read is behind/at 0 → at least 1, so a confirmed
  //   tx isn't stuck showing "Pending".
  const transactionBlockHeight = gdkTx.block_height || 0;
  const confirmations =
    transactionBlockHeight === 0
      ? 0
      : currentBlockHeight === 0 || currentBlockHeight < transactionBlockHeight
      ? 1
      : currentBlockHeight - transactionBlockHeight + 1;

  const requiredConfirmations = asset.isLiquidNetwork()
    ? REQUIRED_CONFIRMATIONS.liquid
    : REQUIRED_CONFIRMATIONS.bitcoin;

  const swapFromAsset = gdkTx.swap_outgoing_asset_id
    ? Asset.fromLiquidId(gdkTx.swap_outgoing_asset_id)
    : undefined;
  const swapToAsset = gdkTx.swap_incoming_asset_id
    ? Asset.fromLiquidId(gdkTx.swap_incoming_asset_id)
    : undefined;

  // From-side amount for swap transactions: raw sats (already negative) + formatted
  let fromAmount: number | undefined;
  let fromAmountFormatted: string | undefined;
  if (type === TransactionType.SWAP && gdkTx.swap_outgoing_satoshi && swapFromAsset) {
    fromAmount = gdkTx.swap_outgoing_satoshi;
    fromAmountFormatted = utilsService.format.crypto(
      gdkTx.swap_outgoing_satoshi,
      swapFromAsset,
      displayUnit,
      currency,
    );
  }

  // To-side amount for swap transactions: raw sats (already positive) + formatted,
  // always shown with '+' (matches the from-leg's unconditional '-')
  let toAmount: number | undefined;
  let toAmountFormatted: string | undefined;
  if (type === TransactionType.SWAP && gdkTx.swap_incoming_satoshi && swapToAsset) {
    toAmount = gdkTx.swap_incoming_satoshi;
    toAmountFormatted = utilsService.format.crypto(
      gdkTx.swap_incoming_satoshi,
      swapToAsset,
      displayUnit,
      currency,
      { sign: 'always' },
    );
  }

  return {
    id: gdkTx.txhash || `tx-${Date.now()}`,
    type,
    timestamp: (gdkTx.created_at_ts || 0) / 1000, // Milliseconds since epoch (GDK uses microseconds)
    amount,
    amountFormatted,
    amountCompactFormatted,
    fiatAmount: fiatAmountFormatted,
    fiatAmountUnsigned: fiatAmountUnsignedFormatted,
    isPending: confirmations < requiredConfirmations,
    asset,
    txHash: gdkTx.txhash,
    blockHeight: gdkTx.block_height,
    confirmations,
    fromAssetTicker: swapFromAsset
      ? utilsService.units.getAssetUnitLabel(swapFromAsset, displayUnit)
      : undefined,
    toAssetTicker: swapToAsset
      ? utilsService.units.getAssetUnitLabel(swapToAsset, displayUnit)
      : undefined,
    fromAsset: swapFromAsset || undefined,
    toAsset: swapToAsset || undefined,
    fromAmount,
    fromAmountFormatted,
    toAmount,
    toAmountFormatted,
    receiveAddress,
    recipientGetsAmount,
    recipientGetsFormatted,
    recipientGetsTicker,
    feeAmount,
    feeFormatted,
    feeAmountFiat: feeFiatFormatted,
    canRbf: gdkTx.can_rbf || false,
    blindingUrl,
    // Fee transaction: the non-L-BTC asset this L-BTC fee was paid for (undefined otherwise)
    feeForAsset,
    feePurpose,
  };
}

export function useTransactions(asset: Asset, currentBlockHeight: number = 0) {
  const { getTransactions } = useWallet();
  const { currentWallet } = useApp();

  const { rate } = useExchangeRate();
  const { displayUnit } = useUtils();

  const walletId = currentWallet?.id;

  const isUnknown = asset.isUnknown();

  // Determine fee asset based on transaction asset type
  // Fee is always paid in the network's native asset (L-BTC for Liquid, BTC for Bitcoin)
  const feeAsset = useMemo(() => {
    if (isUnknown) return Asset.fromId(AssetId.LBTC); // Default, won't be used
    // No isTaxiFee here: an indexed tx's `fee` is always network-denominated, and the
    // Taxi in-asset fee is applied later as an enrichment.
    return Asset.fromId(feeAssetIdFor(asset));
  }, [asset, isUnknown]);

  const gdkTransactions = isUnknown ? [] : getTransactions(asset);

  const baseTransactions = useMemo(() => {
    if (isUnknown) return [];
    return gdkTransactions.map(gdkTx =>
      mapTransaction(gdkTx, asset, feeAsset, currentBlockHeight, displayUnit, rate),
    );
  }, [asset, feeAsset, gdkTransactions, currentBlockHeight, displayUnit, rate, isUnknown]);

  // Phase 2: Async enrichment from SwapOrder + TransactionMetadata databases
  const [swapOrderMap, setSwapOrderMap] = useState<Map<string, SwapOrder>>(new Map());
  const [metadataMap, setMetadataMap] = useState<Map<string, TransactionMetadata>>(new Map());

  // Stable key for dependency — only re-run when actual tx hashes change
  const txHashKey = useMemo(
    () =>
      baseTransactions
        .map(tx => tx.txHash)
        .filter(Boolean)
        .join(','),
    [baseTransactions],
  );

  // Keyed by wallet too: a wallet switch with an identical hash set must not count as loaded.
  const enrichmentKey = `${walletId}:${txHashKey}`;
  const [loadedEnrichmentKey, setLoadedEnrichmentKey] = useState<string>();
  const isEnrichmentLoaded = !txHashKey || loadedEnrichmentKey === enrichmentKey;

  useEffect(() => {
    if (!txHashKey || !walletId) {
      setSwapOrderMap(new Map());
      setMetadataMap(new Map());
      return;
    }

    const txHashes = txHashKey.split(',');
    let cancelled = false;

    // Fetch both in parallel — independent operations, use allSettled
    Promise.allSettled([
      swapOrderStorage.getByTxHashes(txHashes, walletId),
      transactionMetadataStorage.getByTxHashes(txHashes, walletId),
    ]).then(results => {
      if (!cancelled) {
        const swapMap =
          results[0].status === 'fulfilled' ? results[0].value : new Map<string, SwapOrder>();
        const metaMap =
          results[1].status === 'fulfilled'
            ? results[1].value
            : new Map<string, TransactionMetadata>();
        setSwapOrderMap(swapMap);
        setMetadataMap(metaMap);
        if (results[0].status === 'fulfilled') setLoadedEnrichmentKey(enrichmentKey);
        if (swapMap.size > 0) {
          logger.debug(LOG_TAG, `Enriched ${swapMap.size} transactions with SwapOrder data`);
        }
        if (metaMap.size > 0) {
          logger.debug(LOG_TAG, `Enriched ${metaMap.size} transactions with metadata`);
        }
      }
    });

    return () => {
      cancelled = true;
    };
  }, [txHashKey, walletId, enrichmentKey]);

  // Phase 3: Ghost pending swap transactions (peg + atomic placeholders before GDK indexes them)
  const swapGhostTxs = useGhostSwapTransactions(asset, txHashKey, displayUnit, rate, walletId);

  // Ghost pending SEND rows — shown instantly after broadcast, before GDK indexes the tx
  const sendGhostTxs = useGhostSendTransactions(asset, txHashKey, displayUnit, rate);

  // Merge base transactions with SwapOrder + metadata enrichment
  const transactions = useMemo(() => {
    const ghost = [...sendGhostTxs, ...swapGhostTxs];
    // Ghosts are usually the newest rows, but an atomic ghost can be up to
    // 30 min old while newer real txs land — merge chronologically (stable
    // sort keeps GDK's relative order for equal timestamps).
    const mergeByDate = (rows: Transaction[]) =>
      ghost.length > 0 ? [...ghost, ...rows].sort((a, b) => b.timestamp - a.timestamp) : rows;

    if (swapOrderMap.size === 0 && metadataMap.size === 0) {
      return mergeByDate(baseTransactions);
    }

    const currency = rate?.currency ?? CurrencyCode.USD;

    const enriched = baseTransactions.map(tx => {
      if (!tx.txHash) return tx;

      const order = swapOrderMap.get(tx.txHash);
      const meta = metadataMap.get(tx.txHash);

      if (!order && !meta) return tx;

      const failed = order ? isSwapOrderFailed(order) : false;
      const taxiAssetFee = meta?.assetFee ? Number(meta.assetFee) : 0;
      // GDK's amount is the full outflow (recipient + in-asset fee) — recover the recipient part.
      const taxiRecipientGets = taxiAssetFee > 0 ? Math.abs(tx.amount) - taxiAssetFee : 0;

      // SEND row only: metadata is keyed by txHash, so a cross-chain send's L-BTC fee row
      // shares it and must keep its own address.
      const crossChainOrder = order?.swapType === SwapType.CROSS_CHAIN_SWAP ? order : undefined;
      const swapRecipient =
        order && tx.type === TransactionType.SEND ? swapSendRecipient(order) : undefined;

      const result: Transaction = {
        ...tx,
        ...(meta && {
          note: meta.note || undefined,
          // Raw rate/currency stay in the DB model; only the rebuilt snapshot is exposed.
          fiatRateSnapshot: fiatRateSnapshotFromRaw(meta),
          // Prefer the exact address captured at send time (preserves Liquid confidential
          // form) over GDK's tx-history address, which is always unconfidential for
          // external destinations. Falls back to the GDK value for pre-existing rows.
          ...(!crossChainOrder && { receiveAddress: meta.receiveAddress || tx.receiveAddress }),
          ...(meta.blindingData !== undefined &&
            meta.blindingData !== '' &&
            tx.asset.isLiquidNetwork() && {
              blindingUrl: appendStoredBlindingData(tx.blindingUrl, tx.txHash, meta.blindingData),
            }),
          // Read back, not just written: without this the title reverts to "Received"
          // as soon as GDK indexes the transaction and mergeLiveTransaction takes over.
          isChipSweep: meta.txType === TransactionMetadataType.CHIP_SWEEP,
        }),
        // Taxi: gdkTx.fee is SideSwap's residual L-BTC, not what the user paid.
        ...(taxiAssetFee > 0 && {
          feeAmount: taxiAssetFee,
          isTaxiFee: true,
          ...formatTransactionFee(taxiAssetFee, tx.asset, true, displayUnit, currency, {
            kind: 'live',
            rate,
          }),
          ...(taxiRecipientGets > 0 && {
            recipientGetsAmount: taxiRecipientGets,
            recipientGetsFormatted: utilsService.format.crypto(
              taxiRecipientGets,
              tx.asset,
              displayUnit,
              currency,
            ),
            recipientGetsTicker: utilsService.units.getAssetUnitLabel(tx.asset, displayUnit),
          }),
        }),
        ...(order && {
          provider: getOrderProviderName(order),
          serviceType: order.serviceType,
          orderId: order.orderId,
          depositAddress: order.depositAddress,
          ...(order.refundTxHash === tx.txHash
            ? { isRefund: true }
            : { refundTxHash: order.refundTxHash || undefined }),
          lnurlSource: order.lnurlSource || undefined,
          receiptUrl: order.receiptUrl || undefined,
          // Both legs carry the full breakdown — a peg is one operation, so either side's
          // receipt accounts for all of it, not just its own chain's fee.
          feeBreakdown: swapFeeBreakdownFromOrder(order) ?? undefined,
          ...(swapRecipient && { receiveAddress: swapRecipient }),
        }),
      };

      // Upgrade SEND/RECEIVE → PEG if the SwapOrder is a peg operation
      // NOTE: tx.amountFormatted/amountCompactFormatted/fiatAmount are NOT recomputed here —
      // they were signed using the pre-upgrade type (SEND or RECEIVE), not PEG. This is safe
      // only because a RECEIVE-classified amount is always positive, so 'never' (RECEIVE's
      // sign mode) and 'auto' (PEG's) render identically for it. If that invariant ever
      // changes, these three fields need reformatting with transactionSignMode(PEG) here too.
      const isPeg = order?.isPegOrder;
      if (isPeg && (tx.type === TransactionType.SEND || tx.type === TransactionType.RECEIVE)) {
        const fromAsset = Asset.fromId(order.fromAsset as AssetId);
        const toAsset = Asset.fromId(order.toAsset as AssetId);

        // From-side: total outflow from the same breakdown the fee card renders, so the two
        // can't disagree; falls back to the deposit alone. An outflow — negate before formatting.
        let fromAmount: number | undefined;
        let fromAmountFormatted: string | undefined;
        if (fromAsset && order.depositAmount) {
          const depositSats = Number(order.depositAmount);
          if (!isNaN(depositSats) && depositSats > 0) {
            // `?? depositSats` is dead code today: depositAmount and the fields feeBreakdown is
            // built from (settleAmount, depositNetworkFee) are written atomically in
            // swapOrderStorage.save(), so feeBreakdown is never null while depositAmount is set.
            // Kept only as a defensive fallback for legacy/pre-migration rows.
            const outflow = result.feeBreakdown?.outflow ?? depositSats;
            fromAmount = -outflow;
            fromAmountFormatted = utilsService.format.crypto(
              -outflow,
              fromAsset,
              displayUnit,
              currency,
            );
          }
        }

        // To-side: determine the receive amount (always an inflow — force '+')
        let toAmount: number | undefined;
        let toAmountFormatted: string | undefined;
        if (tx.type === TransactionType.RECEIVE && toAsset) {
          // RECEIVE side: GDK amount IS the real blockchain payout
          const realAmount = Math.abs(tx.amount);
          toAmount = realAmount;
          toAmountFormatted = utilsService.format.crypto(
            realAmount,
            toAsset,
            displayUnit,
            currency,
            { sign: 'always' },
          );
        } else if (tx.type === TransactionType.SEND && toAsset && order.settleAmount) {
          // SEND side: settleAmount from the DB, rendered exact rather than approximate —
          // peg-in withholds max(minimum, percent) and peg-out is sized from the rate SideSwap
          // reports for the order, so neither is a guess.
          const settle = formatSettleAmount(order, toAsset, displayUnit, currency, 'always');
          if (settle) {
            toAmount = settle.amount;
            toAmountFormatted = settle.formatted;
          }
        }

        result.type = TransactionType.PEG;
        result.fromAsset = fromAsset;
        result.toAsset = toAsset;
        result.fromAssetTicker = utilsService.units.getAssetUnitLabel(fromAsset, displayUnit);
        result.toAssetTicker = utilsService.units.getAssetUnitLabel(toAsset, displayUnit);
        if (fromAmount != null) {
          result.fromAmount = fromAmount;
          result.fromAmountFormatted = fromAmountFormatted;
        }
        if (toAmount != null) {
          result.toAmount = toAmount;
          result.toAmountFormatted = toAmountFormatted;
        }

        result.isFailed = failed;
        if (failed) result.isPending = false;
      }

      const isAtomic =
        order?.swapType === SwapType.ATOMIC_SWAP &&
        (tx.type === TransactionType.SEND || tx.type === TransactionType.RECEIVE);
      if (isAtomic) {
        const fromAsset = Asset.fromId(order.fromAsset as AssetId);
        const toAsset = Asset.fromId(order.toAsset as AssetId);
        const depositSats = Number(order.depositAmount);
        const settleSats = Number(order.settleAmount);
        const sign = transactionSignMode(TransactionType.SWAP);

        result.type = TransactionType.SWAP;
        result.fromAsset = fromAsset;
        result.toAsset = toAsset;
        result.fromAssetTicker = utilsService.units.getAssetUnitLabel(fromAsset, displayUnit);
        result.toAssetTicker = utilsService.units.getAssetUnitLabel(toAsset, displayUnit);
        result.amountFormatted = utilsService.format.crypto(
          tx.amount,
          tx.asset,
          displayUnit,
          currency,
          { sign },
        );
        result.amountCompactFormatted = utilsService.format.crypto(
          tx.amount,
          tx.asset,
          displayUnit,
          currency,
          { sign, compactStablecoin: true },
        );
        result.fiatAmount = formatTransactionFiat(tx.amount, tx.asset, rate, { sign });
        result.fiatAmountUnsigned = formatTransactionFiat(tx.amount, tx.asset, rate, {
          sign: 'never',
        });

        // Prefer GDK for the leg that matches this row's asset so amountFormatted and
        // from/to can't disagree on the same screen; the other leg stays on the order.
        const gdkAbs = Math.abs(tx.amount);
        const txIsFromLeg = !fromAsset.isUnknown() && tx.asset.id === fromAsset.id;
        const txIsToLeg = !toAsset.isUnknown() && tx.asset.id === toAsset.id;

        if (!fromAsset.isUnknown()) {
          const fromSats = txIsFromLeg && gdkAbs > 0 ? gdkAbs : depositSats;
          if (!isNaN(fromSats) && fromSats > 0) {
            result.fromAmount = -fromSats;
            result.fromAmountFormatted = utilsService.format.crypto(
              -fromSats,
              fromAsset,
              displayUnit,
              currency,
            );
          }
        }
        if (!toAsset.isUnknown()) {
          const toSats = txIsToLeg && gdkAbs > 0 ? gdkAbs : settleSats;
          if (!isNaN(toSats) && toSats > 0) {
            result.toAmount = toSats;
            result.toAmountFormatted = utilsService.format.crypto(
              toSats,
              toAsset,
              displayUnit,
              currency,
              { sign: 'always' },
            );
          }
        }

        result.isFailed = failed;
        if (failed) result.isPending = false;
      }

      // Pending/failed track SwapOrder lifecycle, not on-chain confirmations. Lightning covers
      // the send and the claim, not a refund, which would be flagged failed.
      const swapOrderDrivesLifecycle =
        order &&
        ((order.swapType === SwapType.LIGHTNING_SWAP &&
          (tx.type === TransactionType.SEND || tx.txHash === order.claimTxHash)) ||
          (order.swapType === SwapType.CROSS_CHAIN_SWAP &&
            (tx.type === TransactionType.SEND || tx.type === TransactionType.RECEIVE)));

      if (swapOrderDrivesLifecycle) {
        result.isFailed = failed;
        result.isPending = order.isActive && !failed;

        // GDK only knows the lockup tx fee, not the provider's cut. A failed swap is refunded
        // and the provider takes nothing.
        const lnTotalFee =
          order.swapType === SwapType.LIGHTNING_SWAP && tx.type === TransactionType.SEND && !failed
            ? lnSendTotalFee(
                Number(order.depositAmount),
                Number(order.settleAmount),
                tx.feeAmount ?? 0,
              )
            : undefined;
        if (lnTotalFee !== undefined) {
          const fee = formatTransactionFee(lnTotalFee, tx.asset, false, displayUnit, currency, {
            kind: 'live',
            rate,
          });
          result.feeAmount = lnTotalFee;
          result.feeFormatted = fee.feeFormatted;
          result.feeAmountFiat = fee.feeAmountFiat;
        }

        // A RECEIVE row already shows the real GDK amount.
        if (tx.type === TransactionType.SEND && order.settleAmount) {
          const toAsset = Asset.fromId(order.toAsset as AssetId);
          if (!toAsset.isUnknown()) {
            const settle = formatSettleAmount(order, toAsset, displayUnit, currency);
            if (settle) {
              result.recipientGetsAmount = settle.amount;
              result.recipientGetsFormatted = settle.formatted;
              result.recipientGetsTicker = utilsService.units.getAssetUnitLabel(
                toAsset,
                displayUnit,
              );
            }
          }
        }
      }

      // Set mini icon for Lightning and cross-chain swap transactions
      // Shows the "other side" asset icon (Lightning, USDT ETH, USDT TRON, etc.).
      // Skipped for FEE rows: a cross-chain send's L-BTC fee entry shares the deposit
      // txHash with its SwapOrder, but the fee row should stay a plain fee.
      if (
        order &&
        tx.type !== TransactionType.FEE &&
        (order.swapType === SwapType.LIGHTNING_SWAP || order.swapType === SwapType.CROSS_CHAIN_SWAP)
      ) {
        const fromId = order.fromAsset as AssetId;
        const toId = order.toAsset as AssetId;
        const externalAssetId = fromId === asset.id ? toId : fromId;
        result.swapIconAsset = Asset.fromId(externalAssetId);
      }

      return result;
    });

    return mergeByDate(enriched);
  }, [baseTransactions, swapOrderMap, metadataMap, swapGhostTxs, sendGhostTxs, rate, displayUnit]);

  const pendingTransactions = useMemo(
    () => transactions.filter(tx => tx.isPending),
    [transactions],
  );

  const confirmedTransactions = useMemo(
    () => transactions.filter(tx => !tx.isPending),
    [transactions],
  );

  // Update settleAmount in DB when real GDK receive amount is known (so send side also shows correct value)
  const settleUpdated = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (swapOrderMap.size === 0) return;

    for (const tx of baseTransactions) {
      if (!tx.txHash || tx.type !== TransactionType.RECEIVE) continue;
      if (settleUpdated.current.has(tx.txHash)) continue;
      const order = swapOrderMap.get(tx.txHash);
      if (!order) continue;
      if (!order.isPegOrder) continue;

      const txHash = tx.txHash;
      const realAmount = Math.abs(tx.amount);
      const currentSettle = Number(order.settleAmount) || 0;
      if (realAmount > 0 && realAmount !== currentSettle) {
        settleUpdated.current.add(txHash);
        swapOrderStorage
          .updateStatus(order.orderId, order.status as SwapOrderStatus, {
            settleAmount: String(realAmount),
          })
          .then(() => {
            logger.log(
              LOG_TAG,
              `settleAmount updated: orderId=${order.orderId}, ${currentSettle} → ${realAmount}`,
            );
            // Patch the one corrected order in place — orders are otherwise fetched once per
            // tx-hash set, so without this the correction stays invisible until remount.
            setSwapOrderMap(prev => {
              const next = new Map(prev);
              next.set(txHash, new SwapOrder({ ...order, settleAmount: String(realAmount) }));
              return next;
            });
          })
          .catch(e => {
            settleUpdated.current.delete(txHash);
            logger.warn(LOG_TAG, `Failed to update settleAmount for ${order.orderId}:`, e);
          });
      }
    }
  }, [baseTransactions, swapOrderMap]);

  return { transactions, pendingTransactions, confirmedTransactions, isEnrichmentLoaded };
}
