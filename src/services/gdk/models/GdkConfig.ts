import type { GdkTransaction } from './GdkTransaction';

export enum GdkNetworkName {
  BITCOIN_MAINNET = 'electrum-mainnet',
  BITCOIN_TESTNET = 'electrum-testnet',
  LIQUID_MAINNET = 'electrum-liquid',
  LIQUID_TESTNET = 'electrum-testnet-liquid',
}

export interface GdkConfig {
  datadir: string;

  tordir?: string;

  registrydir?: string;

  log_level: 'debug' | 'info' | 'warn' | 'error' | 'none';
}

export interface GdkConnectionParams {
  name: GdkNetworkName;

  proxy?: string;

  use_tor?: boolean;

  user_agent?: string;

  spv_enabled?: boolean;

  /** In days */
  cert_expiry_threshold?: number;

  /** Declared but never set anywhere in this codebase — unit unverified against GDK docs; other fee_rate fields in this file are sat/kB, don't assume this one matches without checking GDK's own source. */
  min_fee_rate?: number;

  discount_fees?: boolean;
}

export interface GdkLoginCredentials {
  mnemonic: string;

  /** Usually empty string */
  password?: string;
}

export enum GdkAuthHandlerStatusType {
  DONE = 'done',
  ERROR = 'error',
  CALL = 'call',
  REQUEST_CODE = 'request_code',
  RESOLVE_CODE = 'resolve_code',
}

export interface GdkAuthHandlerStatus {
  /** Added by wrapper, not part of GDK's own response */
  authHandlerId?: string;

  status: GdkAuthHandlerStatusType;

  /** Only present if status is 'error' */
  error?: string;

  /** Only present if status is 'done' */
  result?: unknown;

  /** Only present if status is 'call' */
  action?: string;

  /** Only present if status is 'request_code' or 'resolve_code' */
  required_data?: unknown;
}

export interface GdkNetwork {
  electrum_url?: string;

  policy_asset?: string;

  mainnet?: boolean;

  liquid?: boolean;

  development?: boolean;

  server_type?: string;

  electrum_tls?: boolean;

  electrum_tls_validate_domain?: boolean;

  bip21_prefix?: string;

  csv_buckets?: number[];

  name?: string;

  network?: string;

  wamp_url?: string;

  wamp_cert_pins?: string[];

  asset_registry_url?: string;

  asset_registry_onion_url?: string;
}

export interface GdkRegisterNetworkData {
  name: string;

  network_details: GdkNetwork;
}

export interface GdkPricing {
  currency: string;

  /** e.g., "BITSTAMP", "KRAKEN" */
  exchange: string;
}

export interface GdkSettings {
  pricing?: GdkPricing;

  /** Unit to display amounts in (e.g., "btc", "sat", "mbtc") */
  unit?: string;

  required_num_blocks?: number;

  altimeout?: number;

  sound?: boolean;

  notifications?: {
    email_incoming?: boolean;
    email_outgoing?: boolean;
  };
}

export interface GdkConvertData {
  satoshi?: number;

  /** Uses settings default if not provided */
  fiat_currency?: string;

  /** Uses exchange rate if not provided */
  fiat_rate?: string;
}

export interface GdkAmountData {
  satoshi: number;

  btc: string;

  fiat: string;

  fiat_rate: string;

  fiat_currency: string;

  currency_symbol?: string;
}

export interface GdkCurrencyData {
  all: string[];

  per_exchange: Record<string, string[]>;
}

export interface GdkAddressee {
  address: string;

  satoshi: number;

  asset_id?: string;

  /** Sweep all remaining funds (minus fee) into this output; GDK ignores `satoshi` */
  is_greedy?: boolean;
}

export interface GdkUtxo {
  txhash: string;

  pt_idx: number;

  subaccount: number;

  satoshi: number;

  asset_id?: string;

  /** 0 if unconfirmed */
  block_height?: number;

  /** Address type (e.g. p2wpkh, p2sh-p2wpkh, csv) */
  address_type?: string;

  is_confidential?: boolean;

  /** Script pubkey (when present; Liquid UTXOs often omit this in favour of prevout_script) */
  script?: string;

  /**
   * Script being signed / script code (GDK unspent outputs).
   * For singlesig p2sh-p2wpkh this is the P2PKH-form script code, not the SideSwap redeem_script.
   */
  prevout_script?: string;

  /** Address pointer (final derivation index) */
  pointer?: number;

  /** Singlesig only: compressed user public key (hex) — needed for nested redeem_script */
  public_key?: string;

  /** User path */
  user_path?: number[];

  // Liquid-specific blinding properties (for confidential transactions)

  /** Asset blinding factor (32-byte hex string) */
  assetblinder?: string;

  /** Amount/value blinding factor (32-byte hex string) */
  amountblinder?: string;

  /** Asset commitment (33-byte hex string) */
  asset_tag?: string;

  commitment?: string;

  nonce_commitment?: string;
}

export interface GdkCreateTransactionParams {
  addressees: GdkAddressee[];

  /** Fee rate in sat/kB (divide by 1000 for Sat/vB) */
  fee_rate?: number;

  subaccount?: number;

  utxos?: Record<string, GdkUtxo[]>;

  memo?: string;

  /** Previous transaction for RBF (Replace-By-Fee) replacement.
   *  Pass the full GdkTransaction object from getTransactions().
   *  UTXOs and subaccount must still be provided separately. */
  previous_transaction?: GdkTransaction;
}

export interface GdkCreateTransactionResult {
  transaction?: string;

  transaction_vsize?: number;

  fee: number;

  /** Fee rate used in sat/kB */
  fee_rate: number;

  error?: string;

  /** Resolved addressees (satoshi filled in by GDK for greedy sweep outputs) */
  addressees?: GdkAddressee[];

  change_address?: Record<string, string>;

  change_amount?: Record<string, number>;

  /**
   * Inputs GDK selected for the transaction. Present in the raw reply (the native
   * bridges pass GDK's JSON through verbatim).
   */
  transaction_inputs?: GdkUtxo[];

  is_sweep?: boolean;

  satoshi?: Record<string, number>;
}

export interface GdkSubaccount {
  pointer: number;
  type: string;
  name: string;
  core_descriptors?: string[];
  slip132_extended_pubkey?: string;
}

export interface GdkSubaccountsResult {
  subaccounts: GdkSubaccount[];
}

export interface GdkPreviousAddress {
  address: string;
  address_type: string;
  tx_count: number;
  pointer: number;
  script_pubkey?: string;
  is_internal?: boolean;
  user_path?: number[];
  // Liquid-only
  is_blinded?: boolean;
  unblinded_address?: string;
  blinding_key?: string;
}

/**
 * Result from getPreviousAddresses. `last_pointer` is the cursor for the next page;
 * undefined or 0 means end-of-list.
 */
export interface GdkPreviousAddressesResult {
  last_pointer?: number;
  list: GdkPreviousAddress[];
}

export interface GdkSendTransactionResult {
  txhash?: string;
  txid?: string;
}

/**
 * Reply shape for GDK's `psbt_get_details` (GA_psbt_get_details) — shares the same
 * underlying "new transaction reply" shape GDK uses for create_transaction. Only the
 * fields needed for pre-sign PSET verification are typed here.
 */
export interface GdkPsbtDetails {
  /** Signed per-asset net effect on this wallet (negative = leaving, positive = arriving), keyed by hex Liquid asset id. */
  satoshi?: Record<string, number>;
  /** Network fee in satoshis (always paid in L-BTC on Liquid). */
  fee?: number;
  /**
   * Per-input details from GA_psbt_get_details (used for diagnostics / stricter verify).
   * Wallet inputs include address_type; unmatched inputs often have skip_signing.
   */
  transaction_inputs?: Array<{
    txhash?: string;
    pt_idx?: number;
    address_type?: string;
    skip_signing?: boolean;
    satoshi?: number;
    error?: string;
  }>;
}

export interface GdkNotification {
  sessionId?: string;
  event?: string;
  block?: { block_height?: number };
  network?: { current_state?: string; next_state?: string; wait_ms?: number };
  transaction?: unknown;
  [key: string]: unknown;
}
