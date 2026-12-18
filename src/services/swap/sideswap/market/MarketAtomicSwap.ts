/**
 * Market-path atomic swap: preview (empty UTXOs) + execute (real UTXOs → sign → taker_sign).
 */

import { logger } from '../../../../utils/logger';
import { Asset } from '../../../wallet/types';
import type { NetworkService } from '../../../network/NetworkService';
import type { GdkUtxo } from '../../../gdk/models/GdkConfig';
import { lwkService } from '../../../lwk/LwkService';
import { SwapProviderError, SwapProviderErrorCode } from '../../errors';
import { SwapQuote, SwapType } from '../../types';
import { calculateSwapLimits, NO_MAX_AMOUNT_FALLBACK } from '../../swapLimits';
import { MARKET_QUOTE_EXPIRY_BUFFER_MS, WEBSOCKET_CONFIG } from '../SideSwapConfig';
import type { ServerStatusResult } from '../SideSwapTypes';
import { computeTakerAmounts } from './computeTakerAmounts';
import type { MarketApi } from './MarketApi';
import { resolveMarket } from './resolveMarket';
import { parseQuoteStatus } from './MarketTypes';
import type {
  MarketFeeAsset,
  MarketInfo,
  MarketQuoteNotification,
  ParsedQuoteStatus,
  QuoteStatus,
  QuoteSuccess,
  StartQuotesParams,
} from './MarketTypes';
import { gdkUtxoToMarketUtxo } from './gdkUtxoToMarketUtxo';
import { verifyQuotePset } from './verifyQuotePset';
import { verifyMarketQuoteAgainstConfirmedAmounts } from '../../providers/sideswapVerification';
import { selectUtxosCoveringAmount } from '../selectUtxosCoveringAmount';

const LOG_TAG = 'MarketAtomicSwap';

/** Preview quotes are not executable; keep a short display expiry like Instant Swaps. */
const PREVIEW_EXPIRES_MS = 60_000;

const ZERO_BLINDER = '0'.repeat(64);

/** Resolve market `fee_asset` (Base|Quote) to the Liquid Asset amounts are denominated in. */
function resolveMarketFeeAsset(
  feeSide: MarketFeeAsset,
  assetPair: { base: string; quote: string },
): Asset {
  return Asset.fromLiquidId(feeSide === 'Base' ? assetPair.base : assetPair.quote);
}

function insufficientFunds(message: string): never {
  throw new SwapProviderError({
    code: SwapProviderErrorCode.SWAP_INSUFFICIENT_FUNDS,
    message,
  });
}

function executionFailed(message: string): never {
  throw new SwapProviderError({
    code: SwapProviderErrorCode.SWAP_EXECUTION_FAILED,
    message,
  });
}

type QuoteOkStatus = Exclude<ParsedQuoteStatus, { kind: 'Error' }>;

function parseQuoteNotification(status: QuoteStatus): QuoteOkStatus | SwapProviderError {
  let parsed: ParsedQuoteStatus;
  try {
    parsed = parseQuoteStatus(status);
  } catch {
    return new SwapProviderError({
      code: SwapProviderErrorCode.SWAP_EXECUTION_FAILED,
      message: 'Unexpected market quote status',
    });
  }
  if (parsed.kind === 'Error') {
    return new SwapProviderError({
      code: SwapProviderErrorCode.VALIDATION_ERROR,
      message: parsed.data.error_msg || 'Market quote error',
    });
  }
  return parsed;
}

const NO_MATCHING_ORDERS = 'no matching orders';

function toPreviewError(error: unknown): unknown {
  if (
    error instanceof SwapProviderError &&
    error.code === SwapProviderErrorCode.VALIDATION_ERROR &&
    error.message.trim().toLowerCase() === NO_MATCHING_ORDERS
  ) {
    return new SwapProviderError({
      code: SwapProviderErrorCode.BELOW_MINIMUM,
      message: error.message,
    });
  }
  return error;
}

function lowBalanceError(): SwapProviderError {
  return new SwapProviderError({
    code: SwapProviderErrorCode.SWAP_INSUFFICIENT_FUNDS,
    message: 'Insufficient UTXOs for market quote (LowBalance)',
  });
}

/** Best-effort `stop_quotes` — cleanup only, so a failure is logged and swallowed. */
async function safeStopQuotes(marketApi: MarketApi, context: string): Promise<void> {
  try {
    await marketApi.stopQuotes();
  } catch (error) {
    logger.warn(LOG_TAG, `stop_quotes failed after ${context}`, error);
  }
}

/**
 * `start_quotes` → wait for matching notification → parse status → always `stop_quotes`.
 * Throws on server `Error` status; callers decide how to treat LowBalance vs Success.
 * The quote stream is stopped in `finally` so errors after start do not leave it running.
 * A Success `quote_id` remains usable for `get_quote` / `taker_sign` on the same session.
 */
async function requestQuote(
  marketApi: MarketApi,
  params: StartQuotesParams,
): Promise<{
  feeAsset: MarketFeeAsset;
  quoteSubId: number;
  status: QuoteOkStatus;
}> {
  let started = false;
  try {
    const start = await marketApi.startQuotes(params);
    started = true;
    const notification = await marketApi.waitForQuote({ quoteSubId: start.quote_sub_id });

    const status = parseQuoteNotification(notification.status);
    if (status instanceof SwapProviderError) {
      throw status;
    }

    return {
      feeAsset: start.fee_asset,
      quoteSubId: start.quote_sub_id,
      status,
    };
  } finally {
    if (started) {
      await safeStopQuotes(marketApi, 'requestQuote');
    }
  }
}

export interface MarketAddresses {
  receiveAddress: string;
  changeAddress: string;
}

export interface MarketPreviewDeps {
  marketApi: MarketApi;
  serverStatus: ServerStatusResult | null;
  /** Stable preview-only addresses; avoids deriving two wallet addresses per keystroke. */
  addresses: MarketAddresses;
  /** Cached `list_markets()` result (session-static, like SideSwap's asset registry). */
  markets?: MarketInfo[];
}

export interface MarketPreviewParams {
  sendAsset: Asset;
  receiveAsset: Asset;
  sendAmount: number;
}

export interface MarketQuoteProviderData extends Record<string, unknown> {
  useMarketApi: true;
  assetPair: { base: string; quote: string };
  assetType: 'Base' | 'Quote';
  tradeDir: 'Sell' | 'Buy';
  feeAsset: MarketFeeAsset;
  quoteSubId: number;
  /** Present only on executable Success quotes. */
  quoteId?: number;
  /** Epoch ms when the executable lock expires (Success.ttl). */
  marketQuoteExpiresAt?: number;
  /** Receive address bound into the locked Success quote. */
  receiveAddress?: string;
  /** Re-quotes ask for this amount; `sendAmount` is the deliver amount the Success yields. */
  requestAmount?: number;
}

export function isMarketExecutableQuoteFresh(
  providerData: MarketQuoteProviderData,
  now = Date.now(),
): boolean {
  return (
    providerData.quoteId != null &&
    providerData.marketQuoteExpiresAt != null &&
    providerData.marketQuoteExpiresAt > now + MARKET_QUOTE_EXPIRY_BUFFER_MS
  );
}

export function isMarketQuoteProviderData(data: unknown): data is MarketQuoteProviderData {
  return (
    !!data && typeof data === 'object' && (data as MarketQuoteProviderData).useMarketApi === true
  );
}

function selectSendUtxos(sendAssetUtxos: GdkUtxo[], sendAmount: number): GdkUtxo[] {
  // Market UTXOs require real blinders (`gdkUtxoToMarketUtxo`); never fall back to
  // explicit/unblinded outputs — that only defers failure to mapping or SideSwap.
  const confidential = sendAssetUtxos.filter(
    u =>
      u.assetblinder &&
      u.amountblinder &&
      u.assetblinder !== ZERO_BLINDER &&
      u.amountblinder !== ZERO_BLINDER,
  );
  if (confidential.length === 0) {
    insufficientFunds(
      'No confidential Liquid UTXOs available for SideSwap market (need non-zero asset/amount blinders)',
    );
  }

  // Cover `sendAmount` (already the taker deliver amount from preview, fees included
  // when the fee asset is the send asset). Last input may overshoot.
  const selected = selectUtxosCoveringAmount(confidential, sendAmount);
  if (!selected) {
    insufficientFunds('Insufficient confidential balance for swap');
  }
  return selected;
}

interface AcquiredExecutableQuote {
  success: QuoteSuccess;
  feeAsset: MarketFeeAsset;
  quoteSubId: number;
  deliverAmount: number;
  receiveAmount: number;
  allUtxos: Record<string, GdkUtxo[]>;
  receiveAddress: string;
  expiresAt: number;
}

interface AcquireExecutableQuoteParams {
  sendAsset: Asset;
  receiveAsset: Asset;
  requestAmount: number;
  providerData: MarketQuoteProviderData;
}

interface PreparedExecutableQuote {
  startParams: StartQuotesParams;
  allUtxos: Record<string, GdkUtxo[]>;
  receiveAddress: string;
}

interface MarketExecuteSession {
  quoteId: number;
  deliverAmount: number;
  receiveAmount: number;
  networkFee: number;
  serviceFee: number;
  allUtxos: Record<string, GdkUtxo[]>;
  receiveAddress: string;
}

async function sessionFromLockedQuote(
  liquidNetwork: NetworkService,
  params: {
    quoteId: number;
    sendAmount: number;
    receiveAmount: number;
    networkFee: number;
    serviceFee: number;
    receiveAddress?: string;
  },
): Promise<MarketExecuteSession> {
  const allUtxos = await liquidNetwork.getUnspentOutputs(0);
  const receiveAddress = params.receiveAddress;
  if (!receiveAddress) {
    executionFailed('Locked market quote is missing its receive address');
  }

  return {
    quoteId: params.quoteId,
    deliverAmount: params.sendAmount,
    receiveAmount: params.receiveAmount,
    networkFee: params.networkFee,
    serviceFee: params.serviceFee,
    allUtxos,
    receiveAddress,
  };
}

function sessionFromAcquired(acquired: AcquiredExecutableQuote): MarketExecuteSession {
  return {
    quoteId: acquired.success.quote_id,
    deliverAmount: acquired.deliverAmount,
    receiveAmount: acquired.receiveAmount,
    networkFee: acquired.success.fixed_fee,
    serviceFee: acquired.success.server_fee,
    allUtxos: acquired.allUtxos,
    receiveAddress: acquired.receiveAddress,
  };
}

async function prepareExecutableQuote(
  liquidNetwork: NetworkService,
  params: AcquireExecutableQuoteParams,
  addresses?: MarketAddresses,
): Promise<PreparedExecutableQuote> {
  const { sendAsset, receiveAsset, requestAmount, providerData } = params;

  const sendAssetId = sendAsset.toLiquidId();
  const recvAssetId = receiveAsset.toLiquidId();
  if (!sendAssetId || !recvAssetId) {
    throw new SwapProviderError({
      code: SwapProviderErrorCode.VALIDATION_ERROR,
      message: 'Missing Liquid asset ids for market execute',
    });
  }

  const allUtxos = await liquidNetwork.getUnspentOutputs(0);
  const sendAssetUtxos = allUtxos[sendAssetId] || [];
  if (sendAssetUtxos.length === 0) {
    insufficientFunds(`No UTXOs available for asset ${sendAssetId}`);
  }

  const selected = selectSendUtxos(sendAssetUtxos, requestAmount);
  const marketUtxos = selected.map(gdkUtxoToMarketUtxo);
  logger.log(LOG_TAG, `Selected ${marketUtxos.length} UTXOs for executable market quote`);

  const { receiveAddress, changeAddress } =
    addresses ?? (await fetchMarketAddresses(liquidNetwork));
  const { assetPair, assetType, tradeDir } = providerData;

  return {
    startParams: {
      asset_pair: assetPair,
      asset_type: assetType,
      amount: requestAmount,
      trade_dir: tradeDir,
      utxos: marketUtxos,
      receive_address: receiveAddress,
      change_address: changeAddress,
    },
    allUtxos,
    receiveAddress,
  };
}

export async function fetchMarketAddresses(
  liquidNetwork: NetworkService,
): Promise<MarketAddresses> {
  const [receiveAddr, changeAddr] = await Promise.all([
    liquidNetwork.getReceiveAddress(),
    liquidNetwork.getReceiveAddress(),
  ]);
  if (!receiveAddr?.address || !changeAddr?.address) {
    executionFailed('Failed to get Liquid receive/change addresses');
  }
  return { receiveAddress: receiveAddr.address, changeAddress: changeAddr.address };
}

function toAcquiredExecutableQuote(
  prepared: PreparedExecutableQuote,
  providerData: MarketQuoteProviderData,
  quote: { feeAsset: MarketFeeAsset; quoteSubId: number; success: QuoteSuccess },
): AcquiredExecutableQuote {
  const { feeAsset, quoteSubId, success } = quote;
  const { deliverAmount, receiveAmount } = computeTakerAmounts(
    providerData.tradeDir,
    feeAsset,
    success,
    providerData.assetType,
  );
  const expiresAt = Date.now() + success.ttl;

  logger.log(
    LOG_TAG,
    `Executable quote id=${success.quote_id} deliver=${deliverAmount} receive=${receiveAmount} ttl=${success.ttl}ms`,
  );

  return {
    success,
    feeAsset,
    quoteSubId,
    deliverAmount,
    receiveAmount,
    allUtxos: prepared.allUtxos,
    receiveAddress: prepared.receiveAddress,
    expiresAt,
  };
}

async function acquireExecutableQuote(
  deps: MarketExecuteDeps,
  params: AcquireExecutableQuoteParams,
): Promise<AcquiredExecutableQuote> {
  const prepared = await prepareExecutableQuote(deps.liquidNetwork, params, deps.addresses);
  const { feeAsset, quoteSubId, status } = await requestQuote(deps.marketApi, prepared.startParams);

  if (status.kind === 'LowBalance') {
    throw lowBalanceError();
  }

  return toAcquiredExecutableQuote(prepared, params.providerData, {
    feeAsset,
    quoteSubId,
    success: status.data,
  });
}

export interface MarketExecutableQuoteParams {
  sendAsset: Asset;
  receiveAsset: Asset;
  requestAmount: number;
  providerData: MarketQuoteProviderData;
  minAmount: number;
  maxAmount: number;
}

function toExecutableSwapQuote(
  acquired: AcquiredExecutableQuote,
  params: MarketExecutableQuoteParams,
): SwapQuote<MarketQuoteProviderData> {
  const { sendAsset, receiveAsset, requestAmount, providerData, minAmount, maxAmount } = params;
  const { success, feeAsset, quoteSubId, deliverAmount, receiveAmount, expiresAt } = acquired;
  const exchangeRate = deliverAmount > 0 ? receiveAmount / deliverAmount : 0;

  return {
    id: `market_lock_${success.quote_id}`,
    type: SwapType.ATOMIC_SWAP,
    sendAsset,
    receiveAsset,
    sendAmount: deliverAmount,
    receiveAmount,
    exchangeRate,
    networkFee: success.fixed_fee,
    serviceFee: success.server_fee,
    serviceFeeAsset: resolveMarketFeeAsset(feeAsset, providerData.assetPair),
    networkFeeAsset: resolveMarketFeeAsset(feeAsset, providerData.assetPair),
    minAmount,
    maxAmount,
    expiresAt,
    providerData: {
      ...providerData,
      feeAsset,
      quoteSubId,
      quoteId: success.quote_id,
      marketQuoteExpiresAt: expiresAt,
      receiveAddress: acquired.receiveAddress,
      requestAmount,
    },
  };
}

export interface MarketQuoteStreamHandlers {
  onQuote: (quote: SwapQuote<MarketQuoteProviderData>) => void;
  onError: (error: unknown) => void;
}

export interface MarketQuoteStream {
  /** Synchronous; `stop` also sends a best-effort `stop_quotes`. */
  detach: () => void;
  stop: () => Promise<void>;
}

/** UTXOs and addresses are read once; every re-quote of the open stream reuses them. */
export async function startMarketExecutableQuoteStream(
  deps: MarketExecuteDeps,
  params: MarketExecutableQuoteParams,
  handlers: MarketQuoteStreamHandlers,
): Promise<MarketQuoteStream> {
  const { marketApi, liquidNetwork, addresses } = deps;
  const prepared = await prepareExecutableQuote(liquidNetwork, params, addresses);
  const start = await marketApi.startQuotes(prepared.startParams);
  logger.log(LOG_TAG, `Executable quote stream started sub=${start.quote_sub_id}`);

  let attached = true;

  // Only the first notification is bounded; after that a silent stream shows up as a stale
  // quote.
  let firstQuoteTimer: ReturnType<typeof setTimeout> | null = null;
  const clearFirstQuoteTimer = (): void => {
    if (firstQuoteTimer) {
      clearTimeout(firstQuoteTimer);
      firstQuoteTimer = null;
    }
  };

  const onNotification = (notification: MarketQuoteNotification): void => {
    if (!attached) {
      return;
    }
    clearFirstQuoteTimer();

    const status = parseQuoteNotification(notification.status);
    if (status instanceof SwapProviderError) {
      handlers.onError(status);
      return;
    }
    if (status.kind === 'LowBalance') {
      handlers.onError(lowBalanceError());
      return;
    }
    const acquired = toAcquiredExecutableQuote(prepared, params.providerData, {
      feeAsset: start.fee_asset,
      quoteSubId: start.quote_sub_id,
      success: status.data,
    });
    handlers.onQuote(toExecutableSwapQuote(acquired, params));
  };

  firstQuoteTimer = setTimeout(() => {
    firstQuoteTimer = null;
    if (attached) {
      handlers.onError(
        new SwapProviderError({
          code: SwapProviderErrorCode.SERVICE_UNAVAILABLE,
          message: 'Timed out waiting for market quote',
        }),
      );
    }
  }, WEBSOCKET_CONFIG.requestTimeoutMs);

  const unsubscribe = marketApi.subscribeQuotes(start.quote_sub_id, onNotification);

  const detach = (): void => {
    if (!attached) {
      return;
    }
    attached = false;
    clearFirstQuoteTimer();
    unsubscribe();
  };

  return {
    detach,
    stop: async () => {
      detach();
      await safeStopQuotes(marketApi, 'executable quote stream');
    },
  };
}

/**
 * Preview quote via `start_quotes` with empty UTXOs → expect `LowBalance` (no quote_id).
 */
export async function getPreviewQuote(
  deps: MarketPreviewDeps,
  params: MarketPreviewParams,
): Promise<SwapQuote<MarketQuoteProviderData>> {
  const { marketApi, serverStatus, addresses, markets: cachedMarkets } = deps;
  const { sendAsset, receiveAsset, sendAmount } = params;
  const { receiveAddress, changeAddress } = addresses;

  const markets = cachedMarkets ?? (await marketApi.listMarkets()).markets;
  const resolved = resolveMarket(markets, sendAsset, receiveAsset);

  const { feeAsset, quoteSubId, status } = await requestQuote(marketApi, {
    asset_pair: resolved.assetPair,
    asset_type: resolved.assetType,
    amount: sendAmount,
    trade_dir: resolved.tradeDir,
    utxos: [],
    receive_address: receiveAddress,
    change_address: changeAddress,
  }).catch((error: unknown) => {
    throw toPreviewError(error);
  });

  const amounts = status.data;
  const { deliverAmount, receiveAmount, totalFee } = computeTakerAmounts(
    resolved.tradeDir,
    feeAsset,
    amounts,
    resolved.assetType,
  );
  const feeAssetResolved = resolveMarketFeeAsset(feeAsset, resolved.assetPair);

  if (status.kind === 'Success') {
    logger.warn(
      LOG_TAG,
      'Preview received Success (expected LowBalance with empty utxos); using amounts only',
    );
  }

  logger.log(
    LOG_TAG,
    `Preview ${sendAsset.ticker}→${receiveAsset.ticker}: deliver=${deliverAmount} receive=${receiveAmount} fee=${totalFee}`,
  );

  const limits = calculateSwapLimits(SwapType.ATOMIC_SWAP, serverStatus);
  const exchangeRate = deliverAmount > 0 ? receiveAmount / deliverAmount : 0;

  return {
    id: `market_preview_${quoteSubId}`,
    type: SwapType.ATOMIC_SWAP,
    sendAsset,
    receiveAsset,
    sendAmount: deliverAmount,
    receiveAmount,
    exchangeRate,
    networkFee: amounts.fixed_fee,
    serviceFee: amounts.server_fee,
    serviceFeeAsset: feeAssetResolved,
    networkFeeAsset: feeAssetResolved,
    minAmount: limits.minAmountWithFee,
    maxAmount: limits.maxAmount ?? NO_MAX_AMOUNT_FALLBACK,
    expiresAt: Date.now() + PREVIEW_EXPIRES_MS,
    providerData: {
      useMarketApi: true,
      assetPair: resolved.assetPair,
      assetType: resolved.assetType,
      tradeDir: resolved.tradeDir,
      feeAsset,
      quoteSubId,
    },
  };
}

export interface MarketExecuteDeps {
  marketApi: MarketApi;
  liquidNetwork: NetworkService;
  /** Reused for an executable `start_quotes` instead of deriving two new wallet addresses. */
  addresses?: MarketAddresses;
}

export interface MarketExecuteResult {
  txid: string;
  sendAmount: number;
  receiveAmount: number;
  settleAddress: string;
  quoteId: number;
  exchangeRate: number;
  networkFee: number;
  serviceFee: number;
  feeAsset: Asset;
}

/**
 * Execute atomic swap on the same WebSocket session:
 * reuse Review's locked Success quote → get_quote → verify → signPsbt → taker_sign.
 *
 * If `get_quote` fails on the locked quote, acquire a fresh Success and continue only when
 * it is no worse than the confirmed amounts (same inequalities as Instant `SWAP_ORDER_MISMATCH`).
 * A worse fresh quote is refused — user must re-lock and confirm.
 */
export async function executeMarketAtomicSwap(
  deps: MarketExecuteDeps,
  params: {
    sendAsset: Asset;
    receiveAsset: Asset;
    /** Locked deliver amount from review. */
    sendAmount: number;
    /** Locked receive amount from review. */
    receiveAmount: number;
    networkFee: number;
    serviceFee: number;
    providerData: MarketQuoteProviderData;
  },
): Promise<MarketExecuteResult> {
  const { marketApi, liquidNetwork } = deps;
  const {
    sendAsset,
    receiveAsset,
    sendAmount,
    receiveAmount: lockedReceiveAmount,
    networkFee: lockedNetworkFee,
    serviceFee: lockedServiceFee,
    providerData,
  } = params;

  const sendAssetId = sendAsset.toLiquidId();
  const recvAssetId = receiveAsset.toLiquidId();
  if (!sendAssetId || !recvAssetId) {
    throw new SwapProviderError({
      code: SwapProviderErrorCode.VALIDATION_ERROR,
      message: 'Missing Liquid asset ids for market execute',
    });
  }

  if (!isMarketExecutableQuoteFresh(providerData) || providerData.quoteId == null) {
    throw new SwapProviderError({
      code: SwapProviderErrorCode.SWAP_EXECUTION_FAILED,
      message: 'Market quote expired or missing — refresh and confirm again',
    });
  }

  let session = await sessionFromLockedQuote(liquidNetwork, {
    quoteId: providerData.quoteId,
    sendAmount,
    receiveAmount: lockedReceiveAmount,
    networkFee: lockedNetworkFee,
    serviceFee: lockedServiceFee,
    receiveAddress: providerData.receiveAddress,
  });

  logger.log(LOG_TAG, `Reusing locked market quote id=${session.quoteId}`);

  let quotePset: Awaited<ReturnType<MarketApi['getQuote']>>;
  try {
    quotePset = await marketApi.getQuote({ quote_id: session.quoteId });
  } catch (error) {
    logger.warn(LOG_TAG, 'Locked quote get_quote failed - acquiring fresh executable quote', error);

    const acquired = await acquireExecutableQuote(deps, {
      sendAsset,
      receiveAsset,
      requestAmount: providerData.requestAmount ?? sendAmount,
      providerData,
    });

    if (
      !verifyMarketQuoteAgainstConfirmedAmounts(
        { deliverAmount: acquired.deliverAmount, receiveAmount: acquired.receiveAmount },
        { sendAmount, receiveAmount: lockedReceiveAmount },
      )
    ) {
      throw new SwapProviderError({
        code: SwapProviderErrorCode.SWAP_ORDER_MISMATCH,
        message:
          `Order mismatch: fresh market quote ${acquired.deliverAmount} -> ${acquired.receiveAmount}, ` +
          `expected send <= ${sendAmount} and receive >= ${lockedReceiveAmount}`,
      });
    }

    session = sessionFromAcquired(acquired);
    logger.log(
      LOG_TAG,
      `Executing fresh market quote id=${session.quoteId} (within confirmed bounds)`,
    );
    quotePset = await marketApi.getQuote({ quote_id: session.quoteId });
  }

  const {
    quoteId,
    deliverAmount,
    receiveAmount,
    networkFee,
    serviceFee,
    allUtxos,
    receiveAddress,
  } = session;

  await verifyQuotePset({
    pset: quotePset.pset,
    allUtxos,
    liquidNetwork,
    sendAssetId,
    sendAmount: deliverAmount,
    recvAssetId,
    recvAmount: receiveAmount,
    receiveEphemeralSk: quotePset.receive_ephemeral_sk,
    changeEphemeralSk: quotePset.change_ephemeral_sk,
  });

  const signed = await liquidNetwork.signPsbt(quotePset.pset, allUtxos);
  if (!signed.psbt) {
    executionFailed('GDK signPsbt returned empty PSET');
  }

  if (!lwkService.isReady()) {
    executionFailed('LWK not ready to finalize market PSET after GDK sign');
  }
  const finalizedPset = await lwkService.finalizePset(signed.psbt);

  const signedResult = await marketApi.takerSign({
    quote_id: quoteId,
    pset: finalizedPset,
  });

  await safeStopQuotes(marketApi, 'execute');

  const exchangeRate = deliverAmount > 0 ? receiveAmount / deliverAmount : 0;
  const feeAssetResolved = resolveMarketFeeAsset(providerData.feeAsset, providerData.assetPair);

  return {
    txid: signedResult.txid,
    sendAmount: deliverAmount,
    receiveAmount,
    settleAddress: receiveAddress,
    quoteId,
    exchangeRate,
    networkFee,
    serviceFee,
    feeAsset: feeAssetResolved,
  };
}
