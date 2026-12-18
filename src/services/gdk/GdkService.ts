/**
 * GDK Service
 *
 * High-level TypeScript wrapper for the Green Development Kit (GDK)
 * Provides a clean API for wallet operations
 */

import NativeGdk, { gdkEventEmitter } from './NativeGdk';
import {
  type GdkConfig,
  type GdkConnectionParams,
  type GdkLoginCredentials,
  type GdkAuthHandlerStatus,
  type GdkNetwork,
  type GdkRegisterNetworkData,
  type GdkConvertData,
  type GdkAmountData,
  type GdkCurrencyData,
  type GdkSettings,
  type GdkCreateTransactionParams,
  type GdkCreateTransactionResult,
  type GdkUtxo,
  type GdkSubaccountsResult,
  type GdkSendTransactionResult,
  type GdkNotification,
  type GdkPreviousAddressesResult,
  type GdkPsbtDetails,
  GdkAuthHandlerStatusType,
} from './models/GdkConfig';
import type { GdkTransaction, GdkGetTransactionsParams } from './models/GdkTransaction';
import { GdkError } from './errors';
import { logger } from '../../utils/logger';

const LOG_TAG = 'GdkService';

export class GdkService {
  private sessionId: string | null = null;
  private isInitialized = false;

  /**
   * Initialize GDK library
   *
   * @param config - GDK configuration
   * @example
   * ```typescript
   * await gdkService.initialize({
   *   datadir: '/path/to/data',
   *   log_level: 'info'
   * });
   * ```
   */
  async initialize(config: GdkConfig): Promise<void> {
    if (this.isInitialized) {
      logger.warn(LOG_TAG, 'GDK already initialized');
      return;
    }

    await NativeGdk.initGdk(JSON.stringify(config));
    this.isInitialized = true;
  }

  /**
   * Create a new session
   *
   * @returns sessionId - Unique session identifier
   */
  async createSession(): Promise<string> {
    if (!this.isInitialized) {
      throw new Error('GDK not initialized. Call initialize() first.');
    }

    const newSessionId = await NativeGdk.createSession();
    // Store as default session for backward compatibility
    this.sessionId = newSessionId;
    return newSessionId;
  }

  /**
   * Get current session ID
   */
  getSessionId(): string | null {
    return this.sessionId;
  }

  /**
   * Connect to a network
   *
   * @param sessionId - Session identifier
   * @param params - Connection parameters
   * @example
   * ```typescript
   * await gdkService.connect(sessionId, {
   *   name: 'electrum-mainnet',
   *   use_tor: false
   * });
   * ```
   */
  async connect(sessionId: string, params: GdkConnectionParams): Promise<void> {
    await NativeGdk.connect(sessionId, JSON.stringify(params));
  }

  /**
   * Get all available GDK networks
   *
   * @returns Map of network name → full network definition
   */
  async getNetworks(): Promise<Record<string, GdkNetwork>> {
    const json = await NativeGdk.getNetworks();
    return JSON.parse(json) as Record<string, GdkNetwork>;
  }

  /**
   * Register a custom network
   *
   * @param networkData - Network registration data
   */
  async registerNetwork(networkData: GdkRegisterNetworkData): Promise<void> {
    await NativeGdk.registerNetwork(networkData.name, JSON.stringify(networkData.network_details));
  }

  /**
   * Login with mnemonic
   *
   * @param sessionId - Session identifier
   * @param credentials - Login credentials
   * @returns Auth handler status (resolved when login completes)
   */
  async loginUser(
    sessionId: string,
    credentials: GdkLoginCredentials,
  ): Promise<GdkAuthHandlerStatus> {
    // Start login operation
    const authHandlerId = await NativeGdk.loginUser(
      sessionId,
      '{}', // No hardware device
      JSON.stringify(credentials),
    );

    // Poll auth handler until complete
    return this.pollAuthHandler(authHandlerId);
  }

  /**
   * Poll an auth handler until completion
   *
   * @param authHandlerId - Auth handler identifier
   * @returns Final auth handler status
   */
  private async pollAuthHandler(authHandlerId: string): Promise<GdkAuthHandlerStatus> {
    while (true) {
      const statusJson = await NativeGdk.authHandlerGetStatus(authHandlerId);
      const status: GdkAuthHandlerStatus = JSON.parse(statusJson);
      status.authHandlerId = authHandlerId;

      if (status.status === GdkAuthHandlerStatusType.DONE) {
        // Operation completed successfully
        await NativeGdk.destroyAuthHandler(authHandlerId);
        return status;
      } else if (status.status === GdkAuthHandlerStatusType.ERROR) {
        // Operation failed
        await NativeGdk.destroyAuthHandler(authHandlerId);
        throw new GdkError(status.error || 'GDK operation failed');
      } else if (status.status === GdkAuthHandlerStatusType.CALL) {
        // Continue polling
        await NativeGdk.authHandlerCall(authHandlerId);
        await this.sleep(100); // Wait 100ms between polls
      } else if (
        status.status === GdkAuthHandlerStatusType.REQUEST_CODE ||
        status.status === GdkAuthHandlerStatusType.RESOLVE_CODE
      ) {
        // 2FA required (not implemented yet)
        await NativeGdk.destroyAuthHandler(authHandlerId);
        throw new Error('2FA not implemented yet');
      } else {
        // Unknown status
        await NativeGdk.destroyAuthHandler(authHandlerId);
        throw new Error(`Unknown auth handler status: ${status.status}`);
      }
    }
  }

  /**
   * Generate a 12-word mnemonic
   *
   * @returns mnemonic - 12 words separated by spaces
   */
  async generateMnemonic12(): Promise<string> {
    return NativeGdk.generateMnemonic12();
  }

  /**
   * Validate a mnemonic phrase
   *
   * @param mnemonic - Space-separated mnemonic words or array of words
   * @returns true if valid, false otherwise
   */
  async validateMnemonic(mnemonic: string | string[]): Promise<boolean> {
    const mnemonicStr = Array.isArray(mnemonic) ? mnemonic.join(' ') : mnemonic;
    return NativeGdk.validateMnemonic(mnemonicStr);
  }

  /**
   * Get balance for a subaccount
   *
   * @param sessionId - Session identifier
   * @param subaccount - Subaccount pointer (default 0)
   * @param numConfs - Number of confirmations (default 0)
   * @returns Balance information
   */
  async getBalance(
    sessionId: string,
    subaccount: number = 0,
    numConfs: number = 0,
  ): Promise<Record<string, number>> {
    const authHandlerId = await NativeGdk.getBalance(
      sessionId,
      JSON.stringify({
        subaccount,
        num_confs: numConfs,
        all_coins: true, // Include all coins (important!)
      }),
    );

    const result = await this.pollAuthHandler(authHandlerId);
    return result.result as Record<string, number>;
  }

  /**
   * Get all subaccounts
   *
   * @param sessionId - Session identifier
   * @param refresh - Whether to refresh from server
   * @returns Array of subaccounts
   */
  async getSubaccounts(sessionId: string, refresh: boolean = false): Promise<GdkSubaccountsResult> {
    const authHandlerId = await NativeGdk.getSubaccounts(sessionId, JSON.stringify({ refresh }));

    const result = await this.pollAuthHandler(authHandlerId);
    return result.result as GdkSubaccountsResult;
  }

  /**
   * Get assets (Liquid only)
   *
   * @param sessionId - Session identifier
   * @param assetsId - Array of asset IDs to fetch
   * @param icons - Whether to fetch icons
   * @returns Assets information
   */
  async getAssets(sessionId: string, assetsId?: string[], icons: boolean = true): Promise<unknown> {
    const params: Record<string, unknown> = { icons };
    if (assetsId) {
      params.assets_id = assetsId;
    }

    const assetsJson = await NativeGdk.getAssets(sessionId, JSON.stringify(params));
    return JSON.parse(assetsJson);
  }

  /**
   * Get credentials for the current session
   *
   * @param sessionId - Session identifier
   * @param password - Wallet password (empty string for no password)
   * @returns Credentials information
   */
  async getCredentials(sessionId: string, password: string = ''): Promise<unknown> {
    const authHandlerId = await NativeGdk.getCredentials(sessionId, JSON.stringify({ password }));

    const result = await this.pollAuthHandler(authHandlerId);
    return result.result;
  }

  /**
   * Create a new subaccount
   *
   * @param sessionId - Session identifier
   * @param name - Subaccount name
   * @param type - Subaccount type ('p2wpkh', 'p2sh-p2wpkh', 'p2pkh')
   * @returns Subaccount creation result
   * @example
   * ```typescript
   * const result = await gdkService.createSubaccount(sessionId, 'My Account', 'p2wpkh');
   * ```
   */
  async createSubaccount(
    sessionId: string,
    name: string,
    type: string = 'p2wpkh',
  ): Promise<unknown> {
    const authHandlerId = await NativeGdk.createSubaccount(
      sessionId,
      JSON.stringify({
        name,
        type,
      }),
    );

    const result = await this.pollAuthHandler(authHandlerId);
    return result.result;
  }

  /**
   * Send a reconnect hint to GDK
   *
   * @param sessionId - Session identifier
   * @param hint - Reconnect hint
   * @returns true on success
   * @example
   * ```typescript
   * // Tell GDK to reconnect when device connectivity is restored
   * await gdkService.reconnectHint(sessionId, 'connect');
   * ```
   */
  async reconnectHint(sessionId: string, hint: 'connect'): Promise<boolean> {
    return await NativeGdk.reconnectHint(sessionId, hint);
  }

  /**
   * Get transactions for a subaccount
   *
   * @param sessionId - Session identifier
   * @param params - Transaction query parameters
   * @returns Array of transactions
   * @example
   * ```typescript
   * const transactions = await gdkService.getTransactions(sessionId, {
   *   subaccount: 0,
   *   first: 0,
   *   count: 30
   * });
   * ```
   */
  async getTransactions(
    sessionId: string,
    params: GdkGetTransactionsParams = {},
  ): Promise<GdkTransaction[]> {
    const authHandlerId = await NativeGdk.getTransactions(
      sessionId,
      JSON.stringify({
        subaccount: params.subaccount ?? 0,
        first: params.first ?? 0,
        count: params.count ?? 30,
      }),
    );

    const result = await this.pollAuthHandler(authHandlerId);
    const transactions =
      (result.result as { transactions?: GdkTransaction[] } | undefined)?.transactions || [];

    // swap detection logic
    // will be implemented in NetworkService
    return transactions;
  }

  /**
   * Get previously-used addresses for a subaccount.
   *
   * GDK returns up to ~10 addresses per call. `last_pointer` is a cursor — pass
   * the returned value back to fetch the next page. Undefined or 0 means end-of-list.
   *
   * @param sessionId - Session identifier
   * @param params - `{ subaccount, last_pointer? }`
   */
  async getPreviousAddresses(
    sessionId: string,
    params: { subaccount: number; last_pointer?: number },
  ): Promise<GdkPreviousAddressesResult> {
    const details: { subaccount: number; last_pointer?: number } = {
      subaccount: params.subaccount,
    };
    if (params.last_pointer !== undefined) {
      details.last_pointer = params.last_pointer;
    }

    const authHandlerId = await NativeGdk.getPreviousAddresses(sessionId, JSON.stringify(details));
    const result = await this.pollAuthHandler(authHandlerId);
    return (result.result as GdkPreviousAddressesResult | undefined) ?? { list: [] };
  }

  /**
   * Convert amount between satoshi, BTC, and fiat
   *
   * @param sessionId - Session identifier
   * @param data - Conversion data
   * @returns Converted amount data
   * @example
   * ```typescript
   * const result = await gdkService.convertAmount(sessionId, {
   *   satoshi: 100000000
   * });
   * // Returns: { satoshi: 100000000, btc: "1.00000000", fiat: "45000.00", fiat_rate: "45000.00", ... }
   * ```
   */
  async convertAmount(sessionId: string, data: GdkConvertData): Promise<GdkAmountData> {
    const resultJson = await NativeGdk.convertAmount(sessionId, JSON.stringify(data));
    return JSON.parse(resultJson);
  }

  /**
   * Get available currencies and exchange sources
   *
   * @param sessionId - Session identifier
   * @returns Available currencies data
   * @example
   * ```typescript
   * const currencies = await gdkService.getAvailableCurrencies(sessionId);
   * // Returns: { all: ["USD", "EUR", ...], per_exchange: { "BITSTAMP": ["USD"], ... } }
   * ```
   */
  async getAvailableCurrencies(sessionId: string): Promise<GdkCurrencyData> {
    const resultJson = await NativeGdk.getAvailableCurrencies(sessionId);
    return JSON.parse(resultJson);
  }

  /**
   * Change session settings
   *
   * @param sessionId - Session identifier
   * @param settings - Settings to change
   * @returns Settings change result
   * @example
   * ```typescript
   * await gdkService.changeSettings(sessionId, {
   *   pricing: { currency: "USD", exchange: "BITSTAMP" }
   * });
   * ```
   */
  async changeSettings(sessionId: string, settings: GdkSettings): Promise<void> {
    const authHandlerId = await NativeGdk.changeSettings(sessionId, JSON.stringify(settings));
    await this.pollAuthHandler(authHandlerId);
  }

  /**
   * Get current session settings
   *
   * @param sessionId - Session identifier
   * @returns Current settings
   * @example
   * ```typescript
   * const settings = await gdkService.getSettings(sessionId);
   * // Returns: { pricing: { currency: "USD", exchange: "BITSTAMP" }, ... }
   * ```
   */
  async getSettings(sessionId: string): Promise<GdkSettings> {
    const resultJson = await NativeGdk.getSettings(sessionId);
    return JSON.parse(resultJson);
  }

  /**
   * Validate an address for the current network
   *
   * Checks if an address is valid for the network associated with the session.
   * Uses GDK's GA_validate_address API.
   *
   * @param sessionId - Session identifier
   * @param address - Address string to validate
   * @returns true if address is valid for the network, false otherwise
   * @example
   * ```typescript
   * const isValid = await gdkService.validateAddress(
   *   sessionId,
   *   'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh'
   * );
   * ```
   */
  async validateAddress(sessionId: string, address: string): Promise<boolean> {
    const resultJson = await NativeGdk.validateAddress(sessionId, address);
    const result = JSON.parse(resultJson);
    return result.is_valid === true;
  }

  /**
   * Get unspent outputs (UTXOs) for transaction construction
   *
   * Fetches available UTXOs from the wallet. Required before calling createTransaction.
   *
   * @param sessionId - Session identifier
   * @param subaccount - Subaccount index (default: 0)
   * @param numConfs - Minimum confirmations (default: 0)
   * @returns UTXOs object with asset IDs as keys
   * @example
   * ```typescript
   * const utxos = await gdkService.getUnspentOutputs(sessionId, 0);
   * // Returns: { "btc": [...utxo objects...] }
   * ```
   */
  async getUnspentOutputs(
    sessionId: string,
    subaccount: number = 0,
    numConfs: number = 0,
  ): Promise<Record<string, GdkUtxo[]>> {
    const authHandlerId = await NativeGdk.getUnspentOutputs(
      sessionId,
      JSON.stringify({
        subaccount,
        num_confs: numConfs,
      }),
    );

    const result = await this.pollAuthHandler(authHandlerId);
    return (
      (result.result as { unspent_outputs?: Record<string, GdkUtxo[]> } | undefined)
        ?.unspent_outputs || {}
    );
  }

  /**
   * Create an unsigned transaction
   *
   * Creates a transaction with specified addressees and fee rate.
   * Returns transaction details including vsize for fee calculation.
   *
   * @param sessionId - Session identifier
   * @param params - Transaction parameters
   * @returns Transaction details including vsize, fee, etc.
   * @example
   * ```typescript
   * const result = await gdkService.createTransaction(sessionId, {
   *   addressees: [{ address: 'bc1q...', satoshi: 100000 }],
   *   fee_rate: 5000, // sat/kB (divide by 1000 for Sat/vB)
   *   subaccount: 0
   * });
   * // result.transaction_vsize contains the virtual size
   * ```
   */
  async createTransaction(
    sessionId: string,
    params: GdkCreateTransactionParams,
  ): Promise<GdkCreateTransactionResult> {
    const payload: Record<string, unknown> = {
      addressees: params.addressees,
      fee_rate: params.fee_rate,
      subaccount: params.subaccount ?? 0,
      utxos: params.utxos,
      memo: params.memo,
    };
    if (params.previous_transaction) {
      payload.previous_transaction = params.previous_transaction;
    }

    const authHandlerId = await NativeGdk.createTransaction(sessionId, JSON.stringify(payload));

    const result = await this.pollAuthHandler(authHandlerId);
    return result.result as GdkCreateTransactionResult;
  }

  /**
   * Get a receive address for a subaccount
   *
   * Generates a new receive address or returns the last unused address.
   * Uses GDK's GA_get_receive_address API.
   *
   * @param sessionId - Session identifier
   * @param subaccount - Subaccount pointer (default: 0)
   * @returns Address details with address string
   * @example
   * ```typescript
   * const result = await gdkService.getReceiveAddress(sessionId, 0);
   * console.log('Receive address:', result.address);
   * ```
   */
  async getReceiveAddress(
    sessionId: string,
    subaccount: number = 0,
  ): Promise<{ address: string; pointer?: number; branch?: number }> {
    logger.log(
      LOG_TAG,
      `[getReceiveAddress] START - sessionId: ${sessionId.substring(
        0,
        8,
      )}..., subaccount: ${subaccount}`,
    );

    const requestParams = {
      subaccount,
      address_type: '', // Let GDK choose the default address type
    };
    logger.debug(LOG_TAG, `[getReceiveAddress] Request params: ${JSON.stringify(requestParams)}`);

    const authHandlerId = await NativeGdk.getReceiveAddress(
      sessionId,
      JSON.stringify(requestParams),
    );
    logger.debug(
      LOG_TAG,
      `[getReceiveAddress] Got authHandlerId: ${authHandlerId.substring(0, 8)}...`,
    );

    logger.debug(LOG_TAG, `[getReceiveAddress] Polling auth handler...`);
    const result = await this.pollAuthHandler(authHandlerId);
    logger.debug(LOG_TAG, `[getReceiveAddress] Poll result status: ${result.status}`);

    const r = result.result as { address?: string; pointer?: number; branch?: number } | undefined;
    const address = r?.address || '';
    const pointer = r?.pointer;
    const branch = r?.branch;

    logger.log(LOG_TAG, `[getReceiveAddress] SUCCESS - pointer: ${pointer}, branch: ${branch}`);

    return {
      address,
      pointer,
      branch,
    };
  }

  /**
   * Blind a Liquid transaction
   *
   * Blinds a transaction's amounts and asset types for Liquid network privacy.
   * Required for Liquid transactions before signing.
   *
   * @param sessionId - Session identifier
   * @param transaction - Transaction object from createTransaction
   * @returns Blinded transaction object
   * @example
   * ```typescript
   * const blindedTx = await gdkService.blindTransaction(sessionId, createdTx);
   * ```
   */
  async blindTransaction(sessionId: string, transaction: unknown): Promise<unknown> {
    const authHandlerId = await NativeGdk.blindTransaction(sessionId, JSON.stringify(transaction));

    const result = await this.pollAuthHandler(authHandlerId);
    return result.result;
  }

  /**
   * Sign a transaction
   *
   * Signs a transaction with the wallet's private keys.
   * For Bitcoin: Call directly after createTransaction
   * For Liquid: Call after blindTransaction
   *
   * @param sessionId - Session identifier
   * @param transaction - Transaction object from createTransaction or blindTransaction
   * @returns Signed transaction object
   * @example
   * ```typescript
   * const signedTx = await gdkService.signTransaction(sessionId, createdTx);
   * ```
   */
  async signTransaction(sessionId: string, transaction: unknown): Promise<unknown> {
    const authHandlerId = await NativeGdk.signTransaction(sessionId, JSON.stringify(transaction));

    const result = await this.pollAuthHandler(authHandlerId);
    return result.result;
  }

  /**
   * Send (broadcast) a signed transaction
   *
   * Broadcasts a signed transaction to the network.
   *
   * @param sessionId - Session identifier
   * @param transaction - Signed transaction object from signTransaction
   * @returns Transaction result with txhash
   * @example
   * ```typescript
   * const result = await gdkService.sendTransaction(sessionId, signedTx);
   * console.log('Transaction ID:', result.txhash);
   * ```
   */
  async sendTransaction(
    sessionId: string,
    transaction: unknown,
  ): Promise<GdkSendTransactionResult> {
    const authHandlerId = await NativeGdk.sendTransaction(sessionId, JSON.stringify(transaction));

    const result = await this.pollAuthHandler(authHandlerId);
    return result.result as GdkSendTransactionResult;
  }

  /**
   * Sign a PSET (Partially Signed Elements Transaction)
   *
   * Signs a PSET with the wallet's private keys.
   * Used for atomic swaps on Liquid network.
   *
   * @param sessionId - Session identifier
   * @param psbt - Base64-encoded PSET string
   * @param utxos - UTXOs object from getUnspentOutputs (for signing context)
   * @returns Object with signed PSET: { psbt: "base64-signed-pset" }
   * @example
   * ```typescript
   * const result = await gdkService.signPsbt(sessionId, psetBase64, utxos);
   * console.log('Signed PSET:', result.psbt);
   * ```
   */
  async signPsbt(
    sessionId: string,
    psbt: string,
    utxos: Record<string, GdkUtxo[]>,
  ): Promise<{ psbt: string }> {
    const authHandlerId = await NativeGdk.signPsbt(sessionId, JSON.stringify({ psbt, utxos }));

    const result = await this.pollAuthHandler(authHandlerId);
    return result.result as { psbt: string };
  }

  /**
   * Get details about a PSET
   *
   * Analyzes a PSET and returns transaction details.
   * Used to verify PSET before signing.
   *
   * @param sessionId - Session identifier
   * @param psbt - Base64-encoded PSET string
   * @param utxos - UTXOs object from getUnspentOutputs (for verification context)
   * @returns Transaction details object
   * @example
   * ```typescript
   * const details = await gdkService.getPsbtDetails(sessionId, psetBase64, utxos);
   * // Verify transaction details before signing
   * ```
   */
  async getPsbtDetails(
    sessionId: string,
    psbt: string,
    utxos: Record<string, GdkUtxo[]>,
  ): Promise<GdkPsbtDetails> {
    const authHandlerId = await NativeGdk.getPsbtDetails(
      sessionId,
      JSON.stringify({ psbt, utxos }),
    );

    const result = await this.pollAuthHandler(authHandlerId);
    return result.result as GdkPsbtDetails;
  }

  /**
   * Remove and delete the locally persisted cache for a session.
   * Forces a full Electrum rescan on next connect. Must be called before
   * destroySession() for the given session — GDK only performs the actual
   * on-disk removal after GA_destroy_session runs.
   *
   * @param sessionId - Session identifier
   */
  async removeAccount(sessionId: string): Promise<void> {
    const authHandlerId = await NativeGdk.removeAccount(sessionId);
    await this.pollAuthHandler(authHandlerId);
  }

  /**
   * Destroy a session
   *
   * @param sessionId - Session identifier (if not provided, destroys stored session)
   */
  async destroySession(sessionId?: string): Promise<void> {
    const targetSession = sessionId || this.sessionId;
    if (targetSession) {
      await NativeGdk.destroySession(targetSession);
      if (targetSession === this.sessionId) {
        this.sessionId = null;
      }
    }
  }

  /**
   * Subscribe to GDK notifications
   *
   * @param callback - Callback function to receive notifications
   * @returns Subscription object (call .remove() to unsubscribe)
   */
  subscribeToNotifications(callback: (notification: GdkNotification) => void) {
    return gdkEventEmitter.addListener('GdkNotification', (payload: unknown) => {
      try {
        const notification = JSON.parse(payload as string);
        callback(notification);
      } catch (error) {
        logger.error(LOG_TAG, 'Failed to parse GDK notification:', error);
      }
    });
  }

  /**
   * Utility: Sleep for a given duration
   */
  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

// Export singleton instance
export default new GdkService();
