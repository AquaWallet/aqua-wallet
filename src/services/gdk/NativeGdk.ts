/**
 * Native GDK module interface
 *
 * This module provides direct access to the Blockstream Green Development Kit (GDK)
 * native library through React Native's bridge.
 */

import { NativeModules, NativeEventEmitter } from 'react-native';

export interface INativeGdk {
  /**
   * Get the app's files directory
   *
   * @returns Absolute path to the app's files directory
   */
  getAppFilesDirectory(): Promise<string>;

  /**
   * Initialize GDK with configuration
   *
   * @param config JSON string with GDK configuration
   * @example
   * ```typescript
   * await NativeGdk.initGdk(JSON.stringify({
   *   datadir: '/path/to/data',
   *   log_level: 'info'
   * }));
   * ```
   */
  initGdk(config: string): Promise<boolean>;

  /**
   * Create a new GDK session
   *
   * @returns sessionId - Unique identifier for the session
   */
  createSession(): Promise<string>;

  /**
   * Connect to a network
   *
   * @param sessionId - Session identifier from createSession
   * @param params - JSON string with connection parameters
   * @example
   * ```typescript
   * await NativeGdk.connect(sessionId, JSON.stringify({
   *   name: 'electrum-mainnet',
   *   use_tor: false
   * }));
   * ```
   */
  connect(sessionId: string, params: string): Promise<boolean>;

  /**
   * Destroy a session and free resources
   *
   * @param sessionId - Session identifier to destroy
   */
  destroySession(sessionId: string): Promise<boolean>;

  /**
   * Remove and delete the locally persisted cache for a singlesig session.
   * Must be called BEFORE destroySession() — per GDK docs, the actual removal
   * only takes effect after GA_destroy_session runs.
   *
   * @param sessionId - Session identifier
   * @returns authHandlerId - Auth handler identifier for polling status
   */
  removeAccount(sessionId: string): Promise<string>;

  /**
   * Login user with credentials
   *
   * @param sessionId - Session identifier
   * @param hwDevice - JSON string for hardware device info (use '{}' for software wallet)
   * @param credentials - JSON string with login credentials
   * @returns authHandlerId - Auth handler identifier for polling status
   * @example
   * ```typescript
   * const authHandlerId = await NativeGdk.loginUser(
   *   sessionId,
   *   '{}',
   *   JSON.stringify({ mnemonic: 'word1 word2 ...', password: '' })
   * );
   * ```
   */
  loginUser(sessionId: string, hwDevice: string, credentials: string): Promise<string>;

  /**
   * Get auth handler status (for polling async operations)
   *
   * @param authHandlerId - Auth handler identifier
   * @returns JSON string with status
   */
  authHandlerGetStatus(authHandlerId: string): Promise<string>;

  /**
   * Call auth handler (advance async operation)
   *
   * @param authHandlerId - Auth handler identifier
   */
  authHandlerCall(authHandlerId: string): Promise<boolean>;

  /**
   * Destroy auth handler and free resources
   *
   * @param authHandlerId - Auth handler identifier
   */
  destroyAuthHandler(authHandlerId: string): Promise<boolean>;

  /**
   * Generate a 12-word mnemonic
   *
   * @returns mnemonic - 12 words separated by spaces
   */
  generateMnemonic12(): Promise<string>;

  /**
   * Validate a mnemonic phrase
   *
   * @param mnemonic - Space-separated mnemonic words
   * @returns valid - True if mnemonic is valid
   */
  validateMnemonic(mnemonic: string): Promise<boolean>;

  /**
   * Get all available GDK networks
   *
   * @returns JSON string — object keyed by network name, each value is the full network definition
   */
  getNetworks(): Promise<string>;

  /**
   * Register a custom network
   *
   * @param name - Network name
   * @param networkDetails - JSON string with network configuration
   */
  registerNetwork(name: string, networkDetails: string): Promise<boolean>;

  /**
   * Get balance for a subaccount
   *
   * @param sessionId - Session identifier
   * @param details - JSON string with balance request details
   * @returns authHandlerId - Auth handler identifier for polling status
   */
  getBalance(sessionId: string, details: string): Promise<string>;

  /**
   * Get subaccounts
   *
   * @param sessionId - Session identifier
   * @param details - JSON string with subaccount request details
   * @returns authHandlerId - Auth handler identifier for polling status
   */
  getSubaccounts(sessionId: string, details: string): Promise<string>;

  /**
   * Get assets (Liquid only)
   *
   * @param sessionId - Session identifier
   * @param params - JSON string with asset request parameters
   * @returns JSON string with assets
   */
  getAssets(sessionId: string, params: string): Promise<string>;

  /**
   * Get credentials for a session
   *
   * @param sessionId - Session identifier
   * @param details - JSON string with credential request details
   * @returns authHandlerId - Auth handler identifier for polling status
   * @example
   * ```typescript
   * const authHandlerId = await NativeGdk.getCredentials(
   *   sessionId,
   *   JSON.stringify({ password: '' })
   * );
   * ```
   */
  getCredentials(sessionId: string, details: string): Promise<string>;

  /**
   * Create a new subaccount
   *
   * @param sessionId - Session identifier
   * @param details - JSON string with subaccount details
   * @returns authHandlerId - Auth handler identifier for polling status
   * @example
   * ```typescript
   * const authHandlerId = await NativeGdk.createSubaccount(
   *   sessionId,
   *   JSON.stringify({
   *     name: 'My Account',
   *     type: 'p2wpkh'
   *   })
   * );
   * ```
   */
  createSubaccount(sessionId: string, details: string): Promise<string>;

  /**
   * Send a reconnect hint to GDK
   *
   * @param sessionId - Session identifier
   * @param hint - Reconnect hint
   * @returns true on success
   * @example
   * ```typescript
   * // Tell GDK to reconnect when device connectivity is restored
   * await NativeGdk.reconnectHint(sessionId, 'connect');
   * ```
   */
  reconnectHint(sessionId: string, hint: 'connect'): Promise<boolean>;

  /**
   * Get transactions
   *
   * @param sessionId - Session identifier
   * @param details - JSON string with transaction request details
   * @returns authHandlerId - Auth handler identifier for polling status
   * @example
   * ```typescript
   * const authHandlerId = await NativeGdk.getTransactions(
   *   sessionId,
   *   JSON.stringify({
   *     subaccount: 0,
   *     first: 0,
   *     count: 30
   *   })
   * );
   * ```
   */
  getTransactions(sessionId: string, details: string): Promise<string>;

  /**
   * Get previously-used addresses for a subaccount (paginated via last_pointer).
   *
   * @param sessionId - Session identifier
   * @param details - JSON string with `{ subaccount, last_pointer? }`
   * @returns authHandlerId - Auth handler identifier for polling status
   */
  getPreviousAddresses(sessionId: string, details: string): Promise<string>;

  /**
   * Convert amounts between satoshi, BTC, and fiat
   *
   * @param sessionId - Session identifier
   * @param data - JSON string with conversion data
   * @returns JSON string with converted amounts
   * @example
   * ```typescript
   * const result = await NativeGdk.convertAmount(
   *   sessionId,
   *   JSON.stringify({ satoshi: 100000000 })
   * );
   * // Returns: { satoshi: 100000000, btc: "1.00000000", fiat: "45000.00", ... }
   * ```
   */
  convertAmount(sessionId: string, data: string): Promise<string>;

  /**
   * Get available currencies and exchange sources
   *
   * @param sessionId - Session identifier
   * @returns JSON string with available currencies
   * @example
   * ```typescript
   * const currencies = await NativeGdk.getAvailableCurrencies(sessionId);
   * // Returns: { all: ["USD", "EUR", ...], per_exchange: { "BITSTAMP": ["USD"], ... } }
   * ```
   */
  getAvailableCurrencies(sessionId: string): Promise<string>;

  /**
   * Change session settings
   *
   * @param sessionId - Session identifier
   * @param settings - JSON string with settings to change
   * @returns authHandlerId - Auth handler identifier for polling status
   * @example
   * ```typescript
   * const authHandlerId = await NativeGdk.changeSettings(
   *   sessionId,
   *   JSON.stringify({
   *     pricing: { currency: "USD", exchange: "BITSTAMP" }
   *   })
   * );
   * ```
   */
  changeSettings(sessionId: string, settings: string): Promise<string>;

  /**
   * Get current session settings
   *
   * @param sessionId - Session identifier
   * @returns JSON string with current settings
   * @example
   * ```typescript
   * const settings = await NativeGdk.getSettings(sessionId);
   * // Returns: { pricing: { currency: "USD", exchange: "BITSTAMP" }, ... }
   * ```
   */
  getSettings(sessionId: string): Promise<string>;

  /**
   * Validate an address for the current network
   *
   * Checks if an address is valid for the network associated with this session.
   * Uses GDK's GA_validate_address API.
   *
   * @param sessionId - Session identifier
   * @param address - Address string to validate
   * @returns JSON string with validation result (contains "is_valid" boolean field)
   * @example
   * ```typescript
   * const result = await NativeGdk.validateAddress(
   *   sessionId,
   *   'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh'
   * );
   * const { is_valid } = JSON.parse(result);
   * // Returns: '{"is_valid": true}'
   * ```
   */
  validateAddress(sessionId: string, address: string): Promise<string>;

  /**
   * Get unspent outputs (UTXOs) for transaction construction
   *
   * Fetches available UTXOs from the wallet. Required before calling createTransaction.
   * Uses GDK's GA_get_unspent_outputs API.
   *
   * @param sessionId - Session identifier
   * @param details - JSON string with UTXO request details
   * @returns authHandlerId - Auth handler identifier for polling status
   * @example
   * ```typescript
   * const authHandlerId = await NativeGdk.getUnspentOutputs(
   *   sessionId,
   *   JSON.stringify({
   *     subaccount: 0,
   *     num_confs: 0
   *   })
   * );
   * // Poll auth handler to get UTXOs
   * ```
   */
  getUnspentOutputs(sessionId: string, details: string): Promise<string>;

  /**
   * Create an unsigned transaction
   *
   * Creates a transaction with specified addressees and fee rate.
   * Returns transaction details including vsize for fee calculation.
   * Uses GDK's GA_create_transaction API.
   *
   * IMPORTANT: The details must include 'utxos' field from getUnspentOutputs.
   *
   * @param sessionId - Session identifier
   * @param details - JSON string with transaction details (must include utxos)
   * @returns authHandlerId - Auth handler identifier for polling status
   * @example
   * ```typescript
   * const authHandlerId = await NativeGdk.createTransaction(
   *   sessionId,
   *   JSON.stringify({
   *     addressees: [{ address: 'bc1q...', satoshi: 100000 }],
   *     fee_rate: 5000, // sat/kB
   *     subaccount: 0,
   *     utxos: {...} // Required - from getUnspentOutputs
   *   })
   * );
   * // Poll auth handler to get transaction details including vsize
   * ```
   */
  createTransaction(sessionId: string, details: string): Promise<string>;

  /**
   * Get a receive address for a subaccount
   *
   * Generates a new receive address or returns the last unused address.
   * Uses GDK's GA_get_receive_address API.
   *
   * @param sessionId - Session identifier
   * @param details - JSON string with address request details
   * @returns authHandlerId - Auth handler identifier for polling status
   * @example
   * ```typescript
   * const authHandlerId = await NativeGdk.getReceiveAddress(
   *   sessionId,
   *   JSON.stringify({
   *     subaccount: 0,
   *     address_type: '' // Optional: specific address type
   *   })
   * );
   * // Poll auth handler to get: { address: "bc1q...", pointer: 123, ... }
   * ```
   */
  getReceiveAddress(sessionId: string, details: string): Promise<string>;

  /**
   * Blind a Liquid transaction
   *
   * Blinds a transaction's amounts and asset types for Liquid network privacy.
   * Uses GDK's GA_blind_transaction API.
   *
   * @param sessionId - Session identifier
   * @param transactionHex - JSON string with transaction from createTransaction
   * @returns authHandlerId - Auth handler identifier for polling status
   */
  blindTransaction(sessionId: string, transactionHex: string): Promise<string>;

  /**
   * Sign a transaction
   *
   * Signs a transaction with the wallet's private keys.
   * Uses GDK's GA_sign_transaction API.
   *
   * @param sessionId - Session identifier
   * @param transactionHex - JSON string with transaction from createTransaction or blindTransaction
   * @returns authHandlerId - Auth handler identifier for polling status
   * @example
   * ```typescript
   * const authHandlerId = await NativeGdk.signTransaction(
   *   sessionId,
   *   JSON.stringify(transactionFromCreate)
   * );
   * // Poll auth handler to get signed transaction
   * ```
   */
  signTransaction(sessionId: string, transactionHex: string): Promise<string>;

  /**
   * Send (broadcast) a signed transaction
   *
   * Broadcasts a signed transaction to the network.
   * Uses GDK's GA_send_transaction API.
   *
   * @param sessionId - Session identifier
   * @param transactionHex - JSON string with signed transaction from signTransaction
   * @returns authHandlerId - Auth handler identifier for polling status
   * @example
   * ```typescript
   * const authHandlerId = await NativeGdk.sendTransaction(
   *   sessionId,
   *   JSON.stringify(signedTransaction)
   * );
   * // Poll auth handler to get txid
   * ```
   */
  sendTransaction(sessionId: string, transactionHex: string): Promise<string>;

  /**
   * Sign a PSET (Partially Signed Elements Transaction)
   *
   * Signs a PSET with the wallet's private keys.
   * Used for atomic swaps on Liquid network.
   * Uses GDK's GA_psbt_sign API.
   *
   * @param sessionId - Session identifier
   * @param details - JSON string with PSBT details (psbt, utxos)
   * @returns authHandlerId - Auth handler identifier for polling status
   * @example
   * ```typescript
   * const authHandlerId = await NativeGdk.signPsbt(
   *   sessionId,
   *   JSON.stringify({
   *     psbt: "base64-encoded-pset",
   *     utxos: {...} // UTXOs from getUnspentOutputs
   *   })
   * );
   * // Poll auth handler to get: { psbt: "signed-pset-base64" }
   * ```
   */
  signPsbt(sessionId: string, details: string): Promise<string>;

  /**
   * Get details about a PSET
   *
   * Analyzes a PSET and returns transaction details.
   * Used to verify PSET before signing.
   * Uses GDK's GA_psbt_get_details API.
   *
   * @param sessionId - Session identifier
   * @param details - JSON string with PSBT details (psbt, utxos)
   * @returns authHandlerId - Auth handler identifier for polling status
   * @example
   * ```typescript
   * const authHandlerId = await NativeGdk.getPsbtDetails(
   *   sessionId,
   *   JSON.stringify({
   *     psbt: "base64-encoded-pset",
   *     utxos: {...} // UTXOs from getUnspentOutputs
   *   })
   * );
   * // Poll auth handler to get transaction details
   * ```
   */
  getPsbtDetails(sessionId: string, details: string): Promise<string>;
}

const { AquaGdk } = NativeModules;

if (!AquaGdk) {
  throw new Error(
    'AquaGdk native module is not available. ' +
      'Make sure you rebuilt the app after adding native code.',
  );
}

// Create event emitter for GDK notifications
export const gdkEventEmitter = new NativeEventEmitter(AquaGdk);

// Export the typed native module
export default AquaGdk as INativeGdk;
