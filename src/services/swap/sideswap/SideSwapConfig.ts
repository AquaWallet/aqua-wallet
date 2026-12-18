export const SIDESWAP_CONFIG = {
  mainnet: {
    wsUrl: 'wss://api.sideswap.io/json-rpc-ws',
    httpUrl: 'https://api.sideswap.io',
  },
  testnet: {
    wsUrl: 'wss://api-testnet.sideswap.io/json-rpc-ws',
    httpUrl: 'https://api-testnet.sideswap.io',
  },
  apiKey: 'fee09b63c148b335ccd0c4641c47359c8a7a803c517487bc61ca18edc19a72d5',
  userAgent: 'Aqua',
  version: '1.0.0',
} as const;

/**
 * When true, atomics use Instant Swaps (v1) instead of the market API: provider quotes,
 * Swap-tab price stream, and Instant price-limit UI. Default false — market is always-on;
 * Instant paths stay in the codebase for reactivation.
 */
export const USE_INSTANT_ATOMIC_SWAPS = false;

/** Buffer before market executable quote TTL when treating a lock as expired. */
export const MARKET_QUOTE_EXPIRY_BUFFER_MS = 5_000;

export const WEBSOCKET_CONFIG = {
  maxReconnectAttempts: 5,
  reconnectDelayMs: 1000,
  reconnectDelayMaxMs: 30000,
  /** Health check interval — only needed if React Native WebSocket doesn't handle
   * keepalive properly. Set to 5 minutes to minimize unnecessary traffic. */
  healthCheckIntervalMs: 5 * 60 * 1000,
  requestTimeoutMs: 30000,
} as const;

export function getSideSwapEndpoints(isTestnet: boolean = false) {
  return isTestnet ? SIDESWAP_CONFIG.testnet : SIDESWAP_CONFIG.mainnet;
}

export const PEG_FEE_CONFIG = {
  /**
   * Flat fee SideSwap takes off a peg-in before its percentage, per the formula their API
   * documents: `payout = round((amount − PegInFixedFee) × (1 − PegInFeeRate))`.
   * Fallback only — the live value arrives as the `PegInFixedFee` subscribed value, and it has
   * changed before.
   */
  PEG_IN_FIXED_FEE: 300,
  /**
   * vBytes billed for the peg-out payout transaction; fallback until `server_status` publishes
   * the live `peg_out_bitcoin_tx_vsize`.
   */
  FALLBACK_PEG_OUT_TX_VSIZE: 141,
  /** Service fee percent assumed until `server_status` arrives. */
  DEFAULT_SERVICE_FEE_PERCENT: 0.1,
  /** BTC fee rate (Sat/vB) assumed when neither SideSwap's schedule nor live rates are known. */
  FALLBACK_BTC_FEE_RATE: 10,
} as const;
