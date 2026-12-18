/**
 * Transaction type from GDK
 */
export enum GdkTransactionType {
  INCOMING = 'incoming',
  OUTGOING = 'outgoing',
  REDEPOSIT = 'redeposit',
  UNKNOWN = 'unknown',
  MIXED = 'mixed',
  SWAP = 'swap',
}

/**
 * Transaction input/output
 * Reference: GetTxInOut at gdk_rust/gdk_common/src/model.rs
 */
export interface GdkTransactionInOut {
  address?: string;
  address_type?: string;
  is_internal?: boolean;
  is_output?: boolean;
  is_relevant?: boolean;
  is_spent?: boolean;
  pointer?: number;
  pt_idx?: number;
  satoshi?: number;
  subaccount?: number;
  subtype?: number;
  asset_id?: string;
  assetblinder?: string;
  amountblinder?: string;
}

/**
 * GDK Transaction
 * Reference: TxListItem at gdk_rust/gdk_common/src/model.rs
 */
export interface GdkTransaction {
  addressees?: string[];
  block_height?: number;
  calculated_fee_rate?: number;
  can_cpfp?: boolean;
  can_rbf?: boolean;
  created_at_ts?: number; // Microseconds since epoch
  fee?: number;
  fee_rate?: number;
  has_payment_request?: boolean;
  inputs?: GdkTransactionInOut[];
  instant?: boolean;
  memo?: string;
  outputs?: GdkTransactionInOut[];
  rbf_optin?: boolean;
  satoshi?: Record<string, number>; // Map of asset_id to amount in satoshis
  spv_verified?: string;
  transaction?: string;
  transaction_locktime?: number;
  transaction_outputs?: string[];
  transaction_version?: number;
  transaction_vsize?: number;
  transaction_weight?: number;
  txhash?: string;
  type?: GdkTransactionType;
  vsize?: number;
  // Swap-specific fields (added by swap detection logic)
  swap_outgoing_asset_id?: string;
  swap_outgoing_satoshi?: number;
  swap_incoming_asset_id?: string;
  swap_incoming_satoshi?: number;
}

/**
 * GDK Transaction event notification
 */
export interface GdkTransactionEvent {
  event: 'transaction';
  transaction: {
    subaccounts: number[];
    txhash: string;
    type: string;
  };
}

export interface GdkGetTransactionsParams {
  subaccount?: number; // Subaccount pointer, 0 for default
  first?: number;
  count?: number;
}
