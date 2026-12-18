// ============================================
// JSON-RPC BASE TYPES
// ============================================

export interface SideSwapRequest<T = unknown> {
  id: number;
  method: string;
  params: T | null;
}

export interface SideSwapResponse<T = unknown> {
  id: number;
  method: string;
  result?: T;
  error?: SideSwapError;
}

export interface SideSwapNotification<T = unknown> {
  method: string;
  params: T;
}

export interface SideSwapError {
  code: number;
  message: string;
}

// ============================================
// LOGIN
// ============================================

export interface LoginClientParams {
  api_key: string;
  version: string;
  user_agent: string;
}

// ============================================
// SERVER STATUS
// ============================================

/** One entry of SideSwap's own Bitcoin fee schedule: `value` Sat/vB to confirm within `blocks`. */
export interface SideSwapBitcoinFeeRate {
  blocks: number;
  value: number;
}

/**
 * Everything `server_status` actually returns; the optional fields were dropped at parse time
 * while we hardcoded our own — `peg_out_bitcoin_tx_vsize` as 200 against the server's 141.
 */
export interface ServerStatusResult {
  elements_fee_rate: number;
  min_peg_in_amount: number;
  min_peg_out_amount: number;
  server_fee_percent_peg_in: number;
  server_fee_percent_peg_out: number;
  /**
   * SideSwap's Bitcoin fee schedule for the peg-out payout transaction. Their rates, not
   * ours — mempool.space estimates describe our transactions, not theirs.
   */
  bitcoin_fee_rates?: SideSwapBitcoinFeeRate[];
  /** vBytes SideSwap bills for the peg-out payout transaction. */
  peg_out_bitcoin_tx_vsize?: number;
  /**
   * The new peg API's fee model. Pushed via `subscribe_value`, never returned by `server_status`,
   * and overlaid onto it here. Units trap: these are rates (0.001) where `server_fee_percent_*`
   * are percents (0.1). Formulas live with the maths, in `calculatePegFees`.
   */
  peg_in_fixed_fee?: number;
  peg_in_fee_rate?: number;
  peg_out_fee_rate?: number;
  peg_out_fixed_fee_vsize?: number;
  min_submit_amount?: number;
  price_band?: number;
  policy_asset?: string;
  upload_url?: string;
  PegInWalletBalance?: number;
  PegOutWalletBalance?: number;
}

// ============================================
// ASSETS
// ============================================

export interface AssetsParams {
  embedded_icons: boolean;
}

export interface SideSwapAsset {
  asset_id: string;
  name: string;
  ticker: string;
  precision: number;
  instant_swaps: boolean;
  icon_url?: string;
}

export interface AssetsResult {
  assets: SideSwapAsset[];
}

// ============================================
// PRICE STREAM
// ============================================

export interface SubscribePriceStreamParams {
  asset: string;
  send_bitcoins: boolean;
  send_amount?: number;
  recv_amount?: number;
}

export interface PriceStreamResult {
  asset: string;
  send_bitcoins: boolean;
  send_amount: number;
  recv_amount: number;
  price: number;
  fixed_fee: number;
  subscribe_id: number;
  error_msg?: string;
}

export interface UnsubscribePriceStreamParams {
  subscribe_id: number;
}

// ============================================
// SWAP WEB (ATOMIC SWAP)
// ============================================

export interface StartSwapWebParams {
  asset: string;
  price: number;
  send_bitcoins: boolean;
  send_amount: number;
  recv_amount: number;
}

export interface SwapStartWebResult {
  order_id: string;
  send_asset: string;
  send_amount: number;
  recv_asset: string;
  recv_amount: number;
  upload_url: string;
}

export interface SwapDoneResult {
  order_id: string;
  status: 'Success' | 'ClientError' | 'ServerError';
  send_asset: string;
  send_amount: number;
  recv_asset: string;
  recv_amount: number;
  price: number;
  network_fee: number;
  txid?: string;
  error_msg?: string;
}

// ============================================
// PEG OPERATIONS
// ============================================

export interface PegParams {
  peg_in: boolean;
  recv_addr: string;
  /**
   * Sat/vB SideSwap should build the peg-out payout at, chosen from its `bitcoin_fee_rates`
   * schedule; omitted, the server picks and the quote has to guess the dearest entry.
   *
   * **Declared, not sent yet.** The earlier name `payout_network_fee_rate` was silently ignored
   * (asked for 1 Sat/vB, `start_peg` built the payout at 4); SideSwap confirmed the field is
   * `fee_rate` (sideswap_api/src/lib.rs). Their caveat before we send it: too low a rate delays
   * the payout until their fee-rate cut threshold is met.
   */
  fee_rate?: number;
}

export interface PegStartResult {
  order_id: string;
  peg_addr: string;
  recv_amount?: number;
  created_at: number;
  expires_at: number;
}

export interface PegStatusParams {
  order_id: string;
  peg_in: boolean;
}

export interface PegTransaction {
  tx_hash: string;
  vout: number;
  /** Satoshis that arrived at the peg address. */
  amount: number;
  status: string;
  tx_state: 'InsufficientAmount' | 'Detected' | 'Processing' | 'Done';
  tx_state_code: number;
  detected_confs: number;
  total_confs: number;
  created_at: number;
  /**
   * What SideSwap will pay out, reported from `Detected` onward. Final on peg-in; on peg-out it
   * is net of the service fee only, so showing it there over-promises by their Bitcoin fee —
   * measured 30000 in, payout 29970, 29547 arrived. Undocumented publicly.
   */
  payout?: number;
  payout_txid?: string;
}

export interface PegStatusResult {
  order_id: string;
  peg_in: boolean;
  addr: string;
  addr_recv: string;
  created_at: number;
  expires_at: number;
  list: PegTransaction[];
  /**
   * Sat/vB SideSwap will build the peg-out payout at — their choice, known before any deposit.
   * Null on peg-in. Without it the quote guesses the dearest `bitcoin_fee_rates` entry.
   */
  fee_rate?: number | null;
  /** Null on every peg-out measured so far; presumably where a failed peg is refunded. */
  return_address?: string | null;
}

// ============================================
// WALLET BALANCE SUBSCRIPTION
// ============================================

export type WalletBalanceType = 'PegInWalletBalance' | 'PegOutWalletBalance';

/** Peg pricing values the new API publishes; see `ServerStatusResult` for the formulas. */
export const PEG_FEE_VALUE_KEYS = [
  'PegInFixedFee',
  'PegInFeeRate',
  'PegOutFeeRate',
  'PegOutFixedFeeVsize',
] as const;

export type PegFeeValueType = (typeof PEG_FEE_VALUE_KEYS)[number];

/** Params for a subscribe_value / unsubscribe_value request. */
export interface SubscribeValueParams {
  value: WalletBalanceType;
}

/** Params of a subscribed_value notification (nested; balances in sats, nullable). */
export interface SubscribedValueParams {
  value?: {
    PegInWalletBalance?: { available?: number | null };
    PegOutWalletBalance?: { available?: number | null };
    PegInFixedFee?: { fixed_fee?: number | null };
    PegInFeeRate?: { fee_rate?: number | null };
    PegOutFeeRate?: { fee_rate?: number | null };
    PegOutFixedFeeVsize?: { vsize?: number | null };
  };
}

// ============================================
// EVENT TYPES
// ============================================

export type SideSwapWebSocketEventMap = {
  connected: [];
  disconnected: [];
  serverStatus: [status: ServerStatusResult];
  priceUpdate: [price: PriceStreamResult];
  swapDone: [result: SwapDoneResult];
  error: [error: Error];
};

// ============================================
// HTTP API TYPES (PSET ENDPOINTS)
// ============================================

/**
 * Input UTXO for swap_start HTTP request
 * Contains blinding factors required for Liquid confidential transactions
 */
export interface SwapStartInput {
  txid: string;
  vout: number;
  /** Amount in satoshis */
  value: number;
  /** Asset ID (32-byte hex) */
  asset: string;
  /** Asset blinding factor (32-byte hex) */
  asset_bf: string;
  /** Value/amount blinding factor (32-byte hex) */
  value_bf: string;
}

export interface SwapStartParams {
  order_id: string;
  inputs: SwapStartInput[];
  recv_addr: string;
  change_addr: string;
  send_asset: string;
  send_amount: number;
  recv_asset: string;
  recv_amount: number;
}

export interface SwapStartResponse {
  /** Base64-encoded PSET to be signed */
  pset: string;
  /** Submit ID to use with swap_sign */
  submit_id: string;
}

export interface SwapSignParams {
  order_id: string;
  /** Signed PSET (base64) */
  pset: string;
  submit_id: string;
}

export interface SideSwapHttpRequest<T = unknown> {
  id: number;
  method: string;
  params: T;
}

export interface SideSwapHttpResponse<T = unknown> {
  id: number;
  result?: T;
  error?: SideSwapError;
}
