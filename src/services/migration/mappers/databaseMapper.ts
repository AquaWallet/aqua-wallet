import { invoiceAmountSats } from '../../address/bolt11';
import { mnemonicService } from '../../mnemonic/MnemonicService';
import { isValidCurrencyCode } from '../../settings/types';
import {
  CURRENT_LN_PROVIDER_NAME,
  LN_SWAP_FEE_CONSTANTS,
  LnSwapKind,
} from '../../swap/lightning/LnSwapTypes';
import { PEG_FEE_CONFIG } from '../../swap/sideswap/SideSwapConfig';
import type { PegStatusResult, PegTransaction } from '../../swap/sideswap/SideSwapTypes';
import { consolidatePegStatus, pegOrderStatus, toDbPegStatus } from '../../swap/sideswap/pegStatus';
import { ACTIVE_STATUSES, type ImportedSwapOrder } from '../../swap/SwapOrderStorage';
import { resolvePegSettleAmount } from '../../swap/swapLimits';
import {
  OrderType,
  PegState,
  ServiceFeeType,
  ServiceType,
  SwapOrderStatus,
  SwapType,
} from '../../swap/types';
import {
  TransactionMetadataType,
  type ImportedTransactionMetadata,
} from '../../transactions/types';
import { utilsService } from '../../utils/UtilsService';
import { DisplayUnit } from '../../utils/units';
import { Asset, AssetId } from '../../wallet/types';
import { isRecord } from './jsonValues';
import type {
  DatabaseCounts,
  DatabaseMapperContext,
  DatabaseMigrationPlan,
  FlutterDatabaseExport,
  OrderCollection,
  OrderRowOutcome,
  OrderSkipReason,
} from '../types';

type Row = Record<string, unknown>;

/** Distinct transaction hashes per value of one transaction-row field. */
type HashIndex = ReadonlyMap<string, readonly string[]>;

interface OrderInput {
  row: Row;
  context: DatabaseMapperContext;
  exportedAt: number;
  warn: (code: string) => void;
  /** Transaction hashes per typed destination address, from the transactions collection. */
  sendsTo: HashIndex;
  /** Transaction hashes per order id Flutter stored on the transaction row (`serviceOrderId`). */
  txByServiceOrder: HashIndex;
}

type OrderSkip = { id: string; skip: OrderSkipReason };

type OrderResult = { id: string; order: ImportedSwapOrder } | OrderSkip;

const DAY_MS = 24 * 60 * 60 * 1000;
const TX_HASH = /^[0-9a-f]{64}$/;
// Amounts are decimal digits, asset ids and blinders hex: hex digits cover every field.
const BLINDING_DATA = /^[0-9a-f]+(,[0-9a-f]+)*$/i;
const DECIMAL = /^\d+(\.\d+)?$/;
const HTTP_URL = /^https?:\/\//;
const URL_HOST = /^https?:\/\/(?:[^/?#@]*@)?([^/?#:]+)/i;
const CURRENCY = /^[A-Z]{3}$/;
const ASSET_IDS: ReadonlySet<string> = new Set(
  Object.values(AssetId).filter(id => id !== AssetId.UNKNOWN),
);
const PEG_STATES: ReadonlySet<string> = new Set(Object.values(PegState));

const LIGHTNING_KINDS: ReadonlyMap<string, LnSwapKind> = new Map([
  ['submarine', LnSwapKind.SUBMARINE],
  ['reverse', LnSwapKind.REVERSE],
]);

const NEVER_FUNDED_STATUSES: ReadonlySet<string> = new Set([
  'created',
  'invoiceSet',
  'swapExpired',
]);

const LIGHTNING_STATUSES: ReadonlyMap<string, SwapOrderStatus> = new Map([
  ['created', SwapOrderStatus.WAITING],
  ['invoiceSet', SwapOrderStatus.WAITING],
  ['transactionMempool', SwapOrderStatus.PROCESSING],
  ['transactionConfirmed', SwapOrderStatus.PROCESSING],
  ['invoicePending', SwapOrderStatus.PROCESSING],
  ['submarineBroadcasted', SwapOrderStatus.PROCESSING],
  ['transactionClaimPending', SwapOrderStatus.SENDING],
  ['invoiceSettled', SwapOrderStatus.COMPLETED],
  ['transactionClaimed', SwapOrderStatus.COMPLETED],
  ['invoiceFailedToPay', SwapOrderStatus.FAILED],
  ['transactionLockupFailed', SwapOrderStatus.FAILED],
  ['transactionFailed', SwapOrderStatus.FAILED],
  ['swapExpired', SwapOrderStatus.EXPIRED],
  ['invoiceExpired', SwapOrderStatus.EXPIRED],
  ['swapRefunded', SwapOrderStatus.REFUNDED],
  ['transactionRefunded', SwapOrderStatus.REFUNDED],
]);

// Flutter derives the provider from the API host on display; it is stamped once here instead.
// A swap without a URL predates every provider but Boltz.
const RETIRED_LN_PROVIDER_HOST = 'boltz.exchange';
const RETIRED_LN_PROVIDER_NAME = 'Boltz';

function lnProviderNameForApiUrl(apiUrl: string | undefined): string {
  const host = apiUrl === undefined ? undefined : URL_HOST.exec(apiUrl)?.[1]?.toLowerCase();
  if (
    host === undefined ||
    host === RETIRED_LN_PROVIDER_HOST ||
    host.endsWith(`.${RETIRED_LN_PROVIDER_HOST}`)
  ) {
    return RETIRED_LN_PROVIDER_NAME;
  }
  return CURRENT_LN_PROVIDER_NAME;
}

const CROSS_CHAIN_SERVICES: ReadonlyMap<string, ServiceType> = new Map([
  ['sideshift', ServiceType.SIDESHIFT],
  ['changelly', ServiceType.CHANGELLY],
]);

const ORDER_STATUSES: ReadonlyMap<string, SwapOrderStatus> = new Map([
  ['waiting', SwapOrderStatus.WAITING],
  ['processing', SwapOrderStatus.PROCESSING],
  ['exchanging', SwapOrderStatus.EXCHANGING],
  ['sending', SwapOrderStatus.SENDING],
  ['completed', SwapOrderStatus.COMPLETED],
  ['failed', SwapOrderStatus.FAILED],
  ['refunding', SwapOrderStatus.REFUNDING],
  ['refunded', SwapOrderStatus.REFUNDED],
  ['expired', SwapOrderStatus.EXPIRED],
  // Flutter counts `unknown` as pending. Waiting has aqua-neo ask the provider again, and a 404
  // for an order it no longer knows settles it as expired.
  ['unknown', SwapOrderStatus.WAITING],
]);

const FEE_TYPES: ReadonlyMap<string, ServiceFeeType> = new Map([
  ['flatFee', ServiceFeeType.FLAT],
  ['percentageFee', ServiceFeeType.PERCENTAGE],
]);

const ORDER_TYPES: ReadonlyMap<string, OrderType> = new Map([
  ['fixed', OrderType.FIXED],
  ['variable', OrderType.VARIABLE],
]);

const TRANSACTION_TYPES: ReadonlyMap<string, TransactionMetadataType> = new Map([
  ['aquaSend', TransactionMetadataType.SEND],
  ['moonTopUp', TransactionMetadataType.SEND],
  ['sideswapSwap', TransactionMetadataType.SWAP],
  ['sideshiftSwap', TransactionMetadataType.SWAP],
  ['sideswapPegIn', TransactionMetadataType.PEG_IN],
  ['sideswapPegOut', TransactionMetadataType.PEG_OUT],
  ['boltzSwap', TransactionMetadataType.SUBMARINE_SWAP],
  ['boltzReverseSwap', TransactionMetadataType.REVERSE_SWAP],
  ['boltzRefund', TransactionMetadataType.REFUND],
  ['boltzSendFailed', TransactionMetadataType.SEND_FAILED],
]);

const text = (row: Row, key: string): string | undefined => {
  const value = row[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
};

const integer = (row: Row, key: string): number | undefined => {
  const value = row[key];
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : undefined;
};

const positive = (value: number | undefined): number | undefined =>
  value !== undefined && value > 0 ? value : undefined;

// Isar writes every DateTime as microseconds since the epoch.
const microsToMs = (value: number | undefined): number | undefined =>
  value !== undefined && value > 0 ? Math.floor(value / 1000) : undefined;

// A value past the Date range makes an Invalid Date; leave the date out instead.
const dateOf = (ms: number | undefined): Date | undefined => {
  if (ms === undefined) return undefined;
  const date = new Date(ms);
  return Number.isFinite(date.getTime()) ? date : undefined;
};

const rowId = (row: Row): string => `#${typeof row.id === 'number' ? row.id : '?'}`;

const isActive = (status: SwapOrderStatus): boolean => ACTIVE_STATUSES.includes(status);

/**
 * Whether the swap may still hold money to claim or refund, so it imports only with its secrets:
 * a submarine swap until it completed or was refunded, a reverse swap only while in flight.
 */
const needsSecrets = (status: SwapOrderStatus, kind: LnSwapKind): boolean =>
  kind === LnSwapKind.SUBMARINE
    ? status !== SwapOrderStatus.COMPLETED && status !== SwapOrderStatus.REFUNDED
    : isActive(status);

function assetFrom(value: string | undefined): AssetId | null {
  if (value === undefined) return null;
  // Refund transactions name the chain instead of an asset.
  if (value === 'liquid') return AssetId.LBTC;
  const byLiquidId = Asset.fromLiquidId(value);
  if (!byLiquidId.isUnknown()) return byLiquidId.id;
  return ASSET_IDS.has(value) ? (value as AssetId) : null;
}

function walletOf(
  row: Row,
  context: DatabaseMapperContext,
): { walletId: string; assumed: boolean } | null {
  const stored = text(row, 'walletId');
  if (stored === undefined) {
    return context.fallbackWalletId === null
      ? null
      : { walletId: context.fallbackWalletId, assumed: true };
  }
  const walletId = stored.toLowerCase();
  return mnemonicService.isValidWalletId(walletId) ? { walletId, assumed: false } : null;
}

/** A whole-asset decimal string, as Flutter stored cross-chain amounts, in smallest units. */
function smallestUnits(value: string | undefined, asset: AssetId): string | undefined {
  if (value === undefined || !DECIMAL.test(value)) return undefined;
  const smallest = utilsService.units.convertToSmallestUnit(
    Number(value),
    Asset.fromId(asset),
    DisplayUnit.BTC,
  );
  // Past the safe integers a number is inexact, and from 1e21 it prints in exponent form.
  return Number.isSafeInteger(smallest) ? String(smallest) : undefined;
}

function lightningStatus(
  row: Row,
  kind: LnSwapKind,
  lockup: string | undefined,
): { status: SwapOrderStatus; known: boolean } {
  // A broadcast claim or refund settles the swap, as it does when aqua-neo makes it; the status
  // Flutter stored can be an earlier answer.
  if (text(row, 'refundTxId') !== undefined) {
    return { status: SwapOrderStatus.REFUNDED, known: true };
  }
  if (text(row, 'claimTxId') !== undefined) {
    return { status: SwapOrderStatus.COMPLETED, known: true };
  }
  const stored = text(row, 'lastKnownStatus');
  const mapped = stored === undefined ? SwapOrderStatus.WAITING : LIGHTNING_STATUSES.get(stored);
  const status = mapped ?? SwapOrderStatus.WAITING;
  // The provider calls a receive settled once it holds the preimage, which is before the claim
  // is on chain, and Flutter can broadcast a claim without recording it. The chain decides.
  if (kind === LnSwapKind.REVERSE && status === SwapOrderStatus.COMPLETED) {
    return { status: SwapOrderStatus.CLAIMING, known: true };
  }
  // Flutter keeps the provider's last answer, and one that raced the lockup broadcast leaves a
  // funded swap looking unpaid; an unpaid swap would expire locally with the money locked.
  const lockedUp = kind === LnSwapKind.SUBMARINE && lockup !== undefined;
  return {
    status: status === SwapOrderStatus.WAITING && lockedUp ? SwapOrderStatus.PROCESSING : status,
    known: mapped !== undefined,
  };
}

type LightningSwapRef = { boltzId: string; kind: LnSwapKind };

type LightningIdentity = LightningSwapRef | OrderSkip;

/**
 * Which swap a row is, or why aqua-neo cannot restore it: one answer for the import and for the
 * list of swaps whose secrets it reads.
 */
function lightningIdentity(row: Row): LightningIdentity {
  const boltzId = text(row, 'boltzId');
  if (boltzId === undefined) return { id: rowId(row), skip: 'boltzMalformed' };
  if (row.version !== 'v2') return { id: boltzId, skip: 'boltzV0' };
  const storedKind = text(row, 'kind');
  const kind = LIGHTNING_KINDS.get(storedKind ?? '');
  if (kind === undefined) {
    return { id: boltzId, skip: storedKind === 'chain' ? 'boltzChain' : 'boltzMalformed' };
  }
  // aqua-neo restores only Liquid Lightning swaps; anything else would be restored as one.
  if (row.network !== 'liquid') return { id: boltzId, skip: 'boltzNotLiquid' };
  return { boltzId, kind };
}

/**
 * The lockup Flutter recorded for a swap: the id on the swap row, else, for a submarine swap, the
 * hash on its own transaction row (when there is exactly one), which Flutter writes first. A
 * reverse swap's own row holds its claim instead.
 */
function recordedLockup(
  row: Row,
  { boltzId, kind }: LightningSwapRef,
  txByServiceOrder: HashIndex,
): string | undefined {
  const stored = text(row, 'onchainSubmarineTxId');
  if (stored !== undefined || kind !== LnSwapKind.SUBMARINE) return stored;
  return onlyHash(txByServiceOrder, boltzId);
}

/**
 * A Lightning send Flutter created, keys included, as the send started, and that was never paid:
 * no lockup recorded and a status from before one, or of a swap that lapsed without one. It holds
 * no money, and imported it would join the refund sweep for good.
 */
function neverFunded(row: Row, kind: LnSwapKind, lockup: string | undefined): boolean {
  if (kind !== LnSwapKind.SUBMARINE || lockup !== undefined) return false;
  const stored = text(row, 'lastKnownStatus');
  return stored === undefined || NEVER_FUNDED_STATUSES.has(stored);
}

/** Lightning swaps whose import depends on their secrets being in aqua-neo's keychain. */
export function lightningSwapsNeedingSecrets(source: FlutterDatabaseExport): LightningSwapRef[] {
  const txByServiceOrder = hashesBy(source.collections.transactions, 'serviceOrderId');
  const needed: LightningSwapRef[] = [];
  for (const raw of source.collections.boltzSwaps) {
    if (!isRecord(raw)) continue;
    const identity = lightningIdentity(raw);
    if ('skip' in identity) continue;
    const lockup = recordedLockup(raw, identity, txByServiceOrder);
    if (neverFunded(raw, identity.kind, lockup)) continue;
    const { status } = lightningStatus(raw, identity.kind, lockup);
    if (needsSecrets(status, identity.kind)) needed.push(identity);
  }
  return needed;
}

function mapLightningSwap({
  row,
  context,
  exportedAt,
  warn,
  txByServiceOrder,
}: OrderInput): OrderResult {
  const identity = lightningIdentity(row);
  if ('skip' in identity) return identity;
  const { boltzId, kind } = identity;
  const lockup = recordedLockup(row, identity, txByServiceOrder);
  if (neverFunded(row, kind, lockup)) return { id: boltzId, skip: 'boltzNeverFunded' };
  const { status, known } = lightningStatus(row, kind, lockup);
  if (!known) warn(`lightningStatusUnknown:${boltzId}`);
  if (needsSecrets(status, kind) && !context.boltzIdsWithSecrets.has(boltzId)) {
    // Reading the chain takes no keys, and it may show the claim Flutter never recorded; skipped,
    // a receive that was in fact claimed would leave the history.
    if (status !== SwapOrderStatus.CLAIMING) return { id: boltzId, skip: 'boltzNoSecrets' };
    warn(`claimWithoutSecrets:${boltzId}`);
  }
  const wallet = walletOf(row, context);
  if (wallet === null) return { id: boltzId, skip: 'noWallet' };
  if (wallet.assumed) warn(`walletAssumed:${boltzId}`);

  const hashlock = text(row, 'hashlock');
  const receiverPubkey = text(row, 'receiverPubkey');
  const senderPubkey = text(row, 'senderPubkey');
  const blindingKey = text(row, 'blindingKey');
  const locktime = positive(integer(row, 'locktime'));
  const outAmount = positive(integer(row, 'outAmount'));
  const scriptAddress = text(row, 'scriptAddress') ?? text(row, 'fundingAddrs');
  if (
    hashlock === undefined ||
    receiverPubkey === undefined ||
    senderPubkey === undefined ||
    blindingKey === undefined ||
    locktime === undefined ||
    outAmount === undefined ||
    scriptAddress === undefined
  ) {
    return { id: boltzId, skip: 'boltzMalformed' };
  }

  const submarine = kind === LnSwapKind.SUBMARINE;
  const invoice = text(row, 'invoice');
  const invoiceAmount = invoice === undefined ? undefined : invoiceAmountSats(invoice);
  const boltzUrl = text(row, 'boltzUrl');
  const lnApiUrl = boltzUrl !== undefined && HTTP_URL.test(boltzUrl) ? boltzUrl : undefined;
  if (lnApiUrl === undefined) warn(`lightningHostMissing:${boltzId}`);
  // Flutter broadcast the lockup, died before recording it, then heard the swap failed. The refund
  // sweep looks 28 days back from an order's date unless a lockup is recorded, so such a send is
  // dated at the import, to be asked about for the sweep's whole window.
  const lockupUnrecorded = submarine && lockup === undefined && status === SwapOrderStatus.FAILED;
  if (lockupUnrecorded) warn(`lockupUnrecorded:${boltzId}`);
  const createdAt = lockupUnrecorded
    ? context.importedAt
    : microsToMs(integer(row, 'createdAt')) ?? exportedAt;
  // Field names of the native library's swap script, which restores the swap for a claim or refund.
  const script = {
    swap_type: submarine ? 'Submarine' : 'Reverse',
    funding_addrs: text(row, 'fundingAddrs') ?? scriptAddress,
    hashlock,
    receiver_pubkey: receiverPubkey,
    locktime,
    sender_pubkey: senderPubkey,
    blinding_key: blindingKey,
    side: null,
  };
  const percentFee = submarine
    ? LN_SWAP_FEE_CONSTANTS.SUBMARINE_PERCENT_FEE
    : LN_SWAP_FEE_CONSTANTS.REVERSE_PERCENT_FEE;

  return {
    id: boltzId,
    order: {
      orderId: boltzId,
      walletId: wallet.walletId,
      fromAsset: submarine ? AssetId.LBTC : AssetId.LIGHTNING,
      toAsset: submarine ? AssetId.LIGHTNING : AssetId.LBTC,
      depositAddress: submarine ? scriptAddress : invoice ?? '',
      settleAddress: submarine ? invoice ?? '' : text(row, 'outAddress') ?? '',
      depositAmount: String(submarine ? outAmount : invoiceAmount ?? outAmount),
      settleAmount: submarine ? invoiceAmount?.toString() : String(outAmount),
      serviceFeeType: ServiceFeeType.PERCENTAGE,
      serviceFeeValue: (percentFee * 100).toString(),
      status,
      serviceType: ServiceType.BOLTZ,
      swapType: SwapType.LIGHTNING_SWAP,
      orderType: OrderType.FIXED,
      invoice,
      htlcLocktime: locktime,
      boltzSwapScript: JSON.stringify(script),
      lnApiUrl,
      lnProviderName: lnProviderNameForApiUrl(lnApiUrl),
      onchainTxHash: lockup,
      claimTxHash: text(row, 'claimTxId'),
      refundTxHash: text(row, 'refundTxId'),
      // Only a swap still waiting can lapse; one in flight is never expired locally.
      expiresAt:
        isActive(status) && status !== SwapOrderStatus.WAITING
          ? undefined
          : dateOf(createdAt + DAY_MS),
      createdAt,
      updatedAt: createdAt,
    },
  };
}

function pegTransaction(item: Row): PegTransaction | null {
  const txState = text(item, 'tx_state');
  const txHash = text(item, 'tx_hash');
  if (txState === undefined || !PEG_STATES.has(txState) || txHash === undefined) return null;
  const payoutTxid = text(item, 'payout_txid');
  return {
    tx_hash: txHash,
    vout: integer(item, 'vout') ?? 0,
    amount: integer(item, 'amount') ?? 0,
    status: text(item, 'status') ?? '',
    tx_state: txState as PegTransaction['tx_state'],
    tx_state_code: integer(item, 'tx_state_code') ?? 0,
    detected_confs: integer(item, 'detected_confs') ?? 0,
    total_confs: integer(item, 'total_confs') ?? 0,
    created_at: integer(item, 'created_at') ?? 0,
    ...(typeof item.payout === 'number' ? { payout: item.payout } : {}),
    ...(payoutTxid !== undefined ? { payout_txid: payoutTxid } : {}),
  };
}

/** Flutter's `statusJson` in SideSwap's wire shape, the row's own fields filling what it lacks. */
function pegWire(
  row: Row,
  orderId: string,
  isPegIn: boolean,
  warn: (code: string) => void,
): PegStatusResult {
  let json: Row = {};
  const stored = text(row, 'statusJson');
  if (stored !== undefined) {
    try {
      const parsed: unknown = JSON.parse(stored);
      if (isRecord(parsed)) json = parsed;
      else warn(`pegStatusMalformed:${orderId}`);
    } catch {
      warn(`pegStatusMalformed:${orderId}`);
    }
  }
  const list = Array.isArray(json.list)
    ? json.list.flatMap(item => {
        const tx = isRecord(item) ? pegTransaction(item) : null;
        return tx === null ? [] : [tx];
      })
    : [];
  return {
    order_id: text(json, 'order_id') ?? orderId,
    peg_in: typeof json.peg_in === 'boolean' ? json.peg_in : isPegIn,
    addr: text(row, 'depositAddress') ?? text(json, 'addr') ?? '',
    addr_recv: text(row, 'receiveAddress') ?? text(json, 'addr_recv') ?? '',
    created_at: integer(json, 'created_at') ?? 0,
    expires_at: integer(json, 'expires_at') ?? 0,
    list,
  };
}

function mapPeg({
  row,
  context,
  exportedAt,
  warn,
  sendsTo,
  txByServiceOrder,
}: OrderInput): OrderResult {
  const orderId = text(row, 'orderId');
  if (orderId === undefined || typeof row.isPegIn !== 'boolean') {
    return { id: orderId ?? rowId(row), skip: 'pegMalformed' };
  }
  const isPegIn = row.isPegIn;
  const wallet = walletOf(row, context);
  if (wallet === null) return { id: orderId, skip: 'noWallet' };
  if (wallet.assumed) warn(`walletAssumed:${orderId}`);

  const wire = pegWire(row, orderId, isPegIn, warn);
  const consolidated = consolidatePegStatus(wire);
  // An imported Done peg is taken as completed: its payout may fall outside the fetched
  // transactions and never be seen confirming.
  const status =
    consolidated.state === PegState.DONE
      ? SwapOrderStatus.COMPLETED
      : pegOrderStatus(consolidated.state);
  const createdAt =
    microsToMs(integer(row, 'createdAt')) ?? positive(wire.created_at) ?? exportedAt;
  // Flutter writes the deposit on the peg's own transaction row before its status has it; a peg
  // funded by an ordinary send is linked only by the address that send was typed to.
  const depositTxHash =
    text(row, 'txhash') ??
    consolidated.transaction?.tx_hash ??
    onlyHash(txByServiceOrder, orderId) ??
    onlyHash(sendsTo, wire.addr);
  // Several such transactions fund it too, though none of them can be linked.
  const funded =
    depositTxHash !== undefined ||
    anyHash(txByServiceOrder, orderId) ||
    anyHash(sendsTo, wire.addr);
  const sideSwapExpiry = wire.expires_at > 0 ? dateOf(wire.expires_at) : undefined;
  // Flutter saved a peg on every Direct Peg-In visit and every peg review, before anything was
  // paid: an open one nobody funded expires, or it would sit in the active tab forever.
  const expiresAt = !isActive(status)
    ? sideSwapExpiry
    : funded
    ? undefined
    : sideSwapExpiry ?? dateOf(createdAt + DAY_MS);

  return {
    id: orderId,
    order: {
      orderId,
      walletId: wallet.walletId,
      fromAsset: isPegIn ? AssetId.BTC : AssetId.LBTC,
      toAsset: isPegIn ? AssetId.LBTC : AssetId.BTC,
      depositAddress: wire.addr,
      settleAddress: wire.addr_recv,
      depositAmount: String(
        positive(integer(row, 'amount')) ?? positive(consolidated.transaction?.amount) ?? 0,
      ),
      settleAmount: resolvePegSettleAmount(isPegIn, consolidated.transaction, undefined),
      serviceFeeType: ServiceFeeType.PERCENTAGE,
      serviceFeeValue: String(PEG_FEE_CONFIG.DEFAULT_SERVICE_FEE_PERCENT),
      status,
      serviceType: ServiceType.SIDESWAP,
      swapType: isPegIn ? SwapType.PEG_IN : SwapType.PEG_OUT,
      orderType: OrderType.VARIABLE,
      exchangeRate: '1',
      onchainTxHash: depositTxHash,
      payoutTxHash: consolidated.transaction?.payout_txid,
      pegStatusJson: toDbPegStatus(wire),
      expiresAt,
      createdAt,
      updatedAt: createdAt,
    },
  };
}

function mapCrossChainOrder({ row, context, exportedAt, warn }: OrderInput): OrderResult {
  const orderId = text(row, 'orderId');
  if (orderId === undefined) return { id: rowId(row), skip: 'orderMalformed' };
  const serviceType = CROSS_CHAIN_SERVICES.get(text(row, 'serviceType') ?? '');
  if (serviceType === undefined) return { id: orderId, skip: 'orderServiceUnknown' };
  const fromAsset = assetFrom(text(row, 'fromAsset'));
  const toAsset = assetFrom(text(row, 'toAsset'));
  if (fromAsset === null || toAsset === null) return { id: orderId, skip: 'orderAssetUnknown' };
  const wallet = walletOf(row, context);
  if (wallet === null) return { id: orderId, skip: 'noWallet' };
  if (wallet.assumed) warn(`walletAssumed:${orderId}`);
  // The order's status, addresses and link are worth more than its amounts: one that cannot be
  // read is left out (the deposit amount, which the row requires, at zero) and reported once.
  const unreadable: string[] = [];
  const amountOf = (key: string, asset: AssetId): string | undefined => {
    const stored = text(row, key);
    const amount = smallestUnits(stored, asset);
    if (stored !== undefined && amount === undefined) unreadable.push(key);
    return amount;
  };
  const depositAmount = amountOf('depositAmount', fromAsset);
  const settleAmount = amountOf('settleAmount', toAsset);
  const depositNetworkFee = amountOf('depositCoinNetworkFee', fromAsset);
  const settleNetworkFee = amountOf('settleCoinNetworkFee', toAsset);
  if (depositAmount === undefined || unreadable.length > 0) warn(`amountUnreadable:${orderId}`);

  const mappedStatus = ORDER_STATUSES.get(text(row, 'status') ?? '');
  if (mappedStatus === undefined) warn(`orderStatusUnknown:${orderId}`);
  const status = mappedStatus ?? SwapOrderStatus.INVALID;
  const serviceFeeType = FEE_TYPES.get(text(row, 'serviceFeeType') ?? '') ?? ServiceFeeType.FLAT;
  if (serviceFeeType === ServiceFeeType.FLAT && text(row, 'serviceFeeCurrency') === 'usd') {
    warn(`serviceFeeUsd:${orderId}`);
  }
  const createdAt = microsToMs(integer(row, 'createdAt')) ?? exportedAt;

  return {
    id: orderId,
    order: {
      orderId,
      walletId: wallet.walletId,
      fromAsset,
      toAsset,
      depositAddress: text(row, 'depositAddress') ?? '',
      depositExtraId: text(row, 'depositExtraId'),
      settleAddress: text(row, 'settleAddress') ?? '',
      settleExtraId: text(row, 'settleExtraId'),
      depositAmount: depositAmount ?? '0',
      settleAmount,
      depositNetworkFee,
      settleNetworkFee,
      serviceFeeType,
      serviceFeeValue: text(row, 'serviceFeeValue') ?? '0',
      status,
      serviceType,
      swapType: SwapType.CROSS_CHAIN_SWAP,
      orderType: ORDER_TYPES.get(text(row, 'type') ?? '') ?? OrderType.VARIABLE,
      onchainTxHash: text(row, 'onchainTxHash'),
      expiresAt: isActive(status) ? undefined : dateOf(microsToMs(integer(row, 'expiresAt'))),
      createdAt,
      updatedAt: microsToMs(integer(row, 'updatedAt')) ?? createdAt,
    },
  };
}

type KeptFields = Pick<
  ImportedTransactionMetadata,
  'note' | 'receiveAddress' | 'fiatRateAtExecution' | 'currencyAtExecution' | 'blindingData'
>;

function keptFields(row: Row, counts: DatabaseCounts): KeptFields {
  const rate = row.exchangeRateAtExecution;
  const currency = text(row, 'currencyAtExecution');
  // A rate means nothing without its currency, so the two move together. aqua-neo shows it only
  // for a currency it knows; one it does not is kept for a later build rather than thrown away.
  const rateUsable = typeof rate === 'number' && Number.isFinite(rate) && rate > 0;
  const hasRate = rateUsable && currency !== undefined && CURRENCY.test(currency);
  if (rateUsable && !hasRate) counts.txRateCurrencyMissing++;
  if (hasRate && !isValidCurrencyCode(currency)) counts.txRateCurrencyUnknown++;
  const fiat = hasRate ? { fiatRateAtExecution: String(rate), currencyAtExecution: currency } : {};
  const blinding = text(row, 'blindingData');
  const blindingValid = blinding !== undefined && BLINDING_DATA.test(blinding);
  if (blinding !== undefined && !blindingValid) counts.txBlindingMalformed++;
  return {
    note: text(row, 'note'),
    receiveAddress: text(row, 'receiveAddress'),
    ...fiat,
    blindingData: blindingValid ? blinding : undefined,
  };
}

/** Fills what `into` lacks from `from`; the rate only together with its currency. */
function fillMissing(into: KeptFields, from: KeptFields, counts: DatabaseCounts): void {
  if (into.note === undefined) into.note = from.note;
  else if (from.note !== undefined && from.note !== into.note) counts.txNoteConflict++;
  if (into.receiveAddress === undefined) into.receiveAddress = from.receiveAddress;
  if (into.blindingData === undefined) into.blindingData = from.blindingData;
  if (into.fiatRateAtExecution === undefined && from.fiatRateAtExecution !== undefined) {
    into.fiatRateAtExecution = from.fiatRateAtExecution;
    into.currencyAtExecution = from.currencyAtExecution;
  }
}

const hasSomethingToKeep = (fields: KeptFields): boolean =>
  fields.note !== undefined ||
  fields.receiveAddress !== undefined ||
  fields.fiatRateAtExecution !== undefined ||
  fields.blindingData !== undefined;

function mapTransactions(
  raws: readonly unknown[],
  context: DatabaseMapperContext,
  exportedAt: number,
  counts: DatabaseCounts,
): ImportedTransactionMetadata[] {
  const byKey = new Map<string, ImportedTransactionMetadata>();
  for (const raw of raws) {
    if (!isRecord(raw)) {
      counts.txMalformed++;
      continue;
    }
    const txHash = text(raw, 'txhash')?.toLowerCase();
    if (txHash === undefined || !TX_HASH.test(txHash)) {
      counts.txNoHash++;
      continue;
    }
    const wallet = walletOf(raw, context);
    if (wallet === null) {
      counts.txNoWallet++;
      continue;
    }
    // A ghost row is a real send Flutter had not yet seen confirmed, and the only place its note
    // is kept: imported like any other.
    if (raw.isGhost === true) counts.txFlutterPending++;
    const fields = keptFields(raw, counts);
    const key = `${wallet.walletId}:${txHash}`;
    const earlier = byKey.get(key);
    if (earlier !== undefined) {
      fillMissing(earlier, fields, counts);
      counts.txMerged++;
      continue;
    }
    if (wallet.assumed) counts.txWalletAssumed++;
    const assetId = assetFrom(text(raw, 'assetId')) ?? AssetId.UNKNOWN;
    byKey.set(key, {
      txHash,
      walletId: wallet.walletId,
      assetId,
      network: assetId === AssetId.BTC ? 'bitcoin' : 'liquid',
      txType: TRANSACTION_TYPES.get(text(raw, 'type') ?? '') ?? TransactionMetadataType.SEND,
      ...fields,
      createdAt: exportedAt,
      updatedAt: exportedAt,
    });
  }
  const kept = [...byKey.values()].filter(hasSomethingToKeep);
  counts.txNothingToKeep += byKey.size - kept.length;
  return kept;
}

/** Every real transaction hash per value of `field`, for an order row Flutter never linked. */
function hashesBy(raws: readonly unknown[], field: 'receiveAddress' | 'serviceOrderId'): HashIndex {
  const byValue = new Map<string, string[]>();
  for (const raw of raws) {
    if (!isRecord(raw)) continue;
    const txHash = text(raw, 'txhash')?.toLowerCase();
    const value = text(raw, field);
    if (txHash === undefined || !TX_HASH.test(txHash) || value === undefined) continue;
    const hashes = byValue.get(value) ?? [];
    if (!hashes.includes(txHash)) byValue.set(value, [...hashes, txHash]);
  }
  return byValue;
}

/** The one transaction recorded under `key`, when there is exactly one. */
function onlyHash(index: HashIndex, key: string): string | undefined {
  const hashes = index.get(key);
  return hashes?.length === 1 ? hashes[0] : undefined;
}

function anyHash(index: HashIndex, key: string): boolean {
  return (index.get(key)?.length ?? 0) > 0;
}

export function mapDatabaseExport(
  source: FlutterDatabaseExport,
  context: DatabaseMapperContext,
): DatabaseMigrationPlan {
  const counts: DatabaseCounts = {
    transactions: 0,
    crossChainSwaps: 0,
    lightningSwaps: 0,
    pegs: 0,
    ordersSkipped: 0,
    txNoHash: 0,
    txNoWallet: 0,
    txMalformed: 0,
    txMerged: 0,
    txNothingToKeep: 0,
    txBlindingMalformed: 0,
    txFlutterPending: 0,
    txWalletAssumed: 0,
    txRateCurrencyUnknown: 0,
    txRateCurrencyMissing: 0,
    txNoteConflict: 0,
  };
  const warnings: string[] = [];
  const warn = (code: string): void => {
    warnings.push(code);
  };
  const rows: OrderRowOutcome[] = [];
  const swapOrders: ImportedSwapOrder[] = [];
  const planned = new Set<string>();
  const sendsTo = hashesBy(source.collections.transactions, 'receiveAddress');
  const txByServiceOrder = hashesBy(source.collections.transactions, 'serviceOrderId');

  const importOrders = (
    collection: OrderCollection,
    raws: readonly unknown[],
    map: (input: OrderInput) => OrderResult,
  ): void => {
    for (const raw of raws) {
      const result = map({
        row: isRecord(raw) ? raw : {},
        context,
        exportedAt: source.exportedAt,
        warn,
        sendsTo,
        txByServiceOrder,
      });
      if ('order' in result && !planned.has(result.id)) {
        planned.add(result.id);
        swapOrders.push(result.order);
        rows.push({ collection, id: result.id, outcome: 'planned', status: result.order.status });
        continue;
      }
      const reason: OrderSkipReason = 'skip' in result ? result.skip : 'duplicateOrder';
      rows.push({ collection, id: result.id, outcome: reason });
      warn(`${reason}:${result.id}`);
      counts.ordersSkipped++;
    }
  };

  importOrders('boltzSwaps', source.collections.boltzSwaps, mapLightningSwap);
  importOrders('pegOrders', source.collections.pegOrders, mapPeg);
  importOrders('swapOrders', source.collections.swapOrders, mapCrossChainOrder);
  const plannedIn = (collection: OrderCollection): number =>
    rows.filter(row => row.collection === collection && row.outcome === 'planned').length;
  counts.lightningSwaps = plannedIn('boltzSwaps');
  counts.pegs = plannedIn('pegOrders');
  counts.crossChainSwaps = plannedIn('swapOrders');

  const transactions = mapTransactions(
    source.collections.transactions,
    context,
    source.exportedAt,
    counts,
  );
  counts.transactions = transactions.length;

  return { swapOrders, transactions, rows, counts, warnings };
}
