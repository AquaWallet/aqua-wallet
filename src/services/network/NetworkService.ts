/**
 * Network Service Base Class
 *
 * Base class for network-specific services (Bitcoin, Liquid)
 *
 * Responsibilities:
 * - Session management
 * - Network connection
 * - User authentication
 * - Subaccount operations
 */

import { EventEmitter } from 'events';
import { GdkService } from '../gdk/GdkService';
import { GdkError, NETWORK_NOT_INITIALIZED } from '../gdk/errors';
import { lwkService } from '../lwk';
import { VB_PER_KB } from '../fee/constants';
import { GdkNetworkName } from '../gdk/models/GdkConfig';
import type {
  GdkConnectionParams,
  GdkLoginCredentials,
  GdkAuthHandlerStatus,
  GdkCreateTransactionParams,
  GdkCreateTransactionResult,
  GdkAddressee,
  GdkUtxo,
  GdkSendTransactionResult,
  GdkSubaccount,
  GdkPreviousAddressesResult,
  GdkPsbtDetails,
} from '../gdk/models/GdkConfig';
import type { GdkTransaction } from '../gdk/models/GdkTransaction';
import { AssetId } from '../wallet/types';
import { detectSwapTransactions } from '../transactions/detectSwapTransaction';
import { logger } from '../../utils/logger';
import { duplicateBroadcastTxId } from './duplicateBroadcast';

/**
 * What a broadcast removes from the wallet, carried on the `broadcast` event so the
 * balance can be corrected until GDK's own UTXO set catches up.
 *
 * A discriminated union rather than optional fields: a replacement does not spend an
 * amount, it widens a fee, and the two produce different corrections.
 */
export type BroadcastSpend =
  | {
      kind: 'send';
      assetId: AssetId;
      /** Smallest unit, positive — what reaches the recipient. */
      amount: number;
      feeAmount?: number;
      /** Fee denominated in the sent asset rather than the network's (SideSwap Taxi). */
      feeInAsset?: boolean;
      /** GDK's create reply, when GDK built the tx: the source of change and inputs. */
      createdTx?: GdkCreateTransactionResult;
      /** Signed hex, for outpoints when there is no create reply to read them from. */
      rawHex?: string;
    }
  | {
      kind: 'replacement';
      assetId: AssetId;
      /** Extra fee over the tx being replaced. The original spend is already applied. */
      feeDelta: number;
      createdTx?: GdkCreateTransactionResult;
      rawHex?: string;
    };

export interface BroadcastEvent {
  txHash: string;
  spend: BroadcastSpend;
}

export interface SubaccountInfo {
  pointer: number;
  type: string;
  name: string;
}

export class NetworkService extends EventEmitter {
  protected gdkService: GdkService;
  protected sessionId: string | null = null;
  protected walletHashId: string | null = null;
  protected networkName: GdkNetworkName;
  // Null until a failed connect or a GDK `disconnected` event proves the session down.
  private disconnectedSince: number | null = null;
  private currentBlockHeight: number = 0; // Track current block height from GDK block events

  constructor(gdkService: GdkService, networkName: GdkNetworkName) {
    super(); // Call EventEmitter constructor
    this.gdkService = gdkService;
    this.networkName = networkName;
    this.setupGdkEventListeners();
  }

  /**
   * Setup GDK event listeners
   * Subscribes to GDK notifications and re-emits them for this network
   */
  private setupGdkEventListeners(): void {
    this.gdkService.subscribeToNotifications(notification => {
      // Filter: only process events for this network's session
      if (!this.sessionId || !notification || notification.sessionId !== this.sessionId) {
        return;
      }

      const eventType = notification.event;

      switch (eventType) {
        case 'transaction':
          this.emit('transaction', notification.transaction);
          // Sync LWK wallet when Liquid transaction is detected
          if (this.networkName === GdkNetworkName.LIQUID_MAINNET && lwkService.isReady()) {
            lwkService.syncWallet().catch(err => {
              logger.error(this.networkName, 'Failed to sync LWK on transaction:', err);
            });
          }
          break;

        case 'block':
          // Update current block height from block event
          if (notification.block?.block_height !== undefined) {
            this.currentBlockHeight = notification.block.block_height;
            logger.log(this.networkName, `Block height updated: ${this.currentBlockHeight}`);
          }
          this.emit('block', notification.block);
          break;

        case 'network':
          // Update connection state from GDK network event
          logger.log(
            this.networkName,
            `GDK network event: ${JSON.stringify(notification.network)}`,
          );
          if (notification.network?.current_state !== undefined) {
            this.setDisconnected(notification.network.current_state !== 'connected');
          }
          this.emit('network', notification.network);
          break;

        default:
          // Ignore other events
          break;
      }
    });
  }

  private noSession(): GdkError {
    return new GdkError(`${NETWORK_NOT_INITIALIZED}: ${this.networkName} has no session`);
  }

  /**
   * Create a new session for this network
   */
  async createSession(): Promise<string> {
    if (this.sessionId) {
      logger.warn(this.networkName, 'Session already exists');
      return this.sessionId;
    }

    this.sessionId = await this.gdkService.createSession();
    logger.log(this.networkName, `Session created: ${this.sessionId}`);
    return this.sessionId;
  }

  /**
   * Connect to the network
   * Override this in subclasses to provide network-specific connection logic
   */
  async connect(params?: GdkConnectionParams): Promise<boolean> {
    if (!this.sessionId) {
      throw this.noSession();
    }

    try {
      const connectionParams = params || this.getDefaultConnectionParams();
      await this.gdkService.connect(this.sessionId, connectionParams);
      logger.log(this.networkName, 'Connected to network');

      // GA_connect succeeds even when the server is unreachable: it emits `disconnected` before
      // resolving, so marking the session connected here would erase that. GDK emits one network
      // event per connect, which sets the state.
      return true;
    } catch (error) {
      logger.error(this.networkName, 'Connection failed:', error);
      this.setDisconnected(true);
      return false;
    }
  }

  /**
   * Login with mnemonic
   */
  async loginUser(credentials: GdkLoginCredentials): Promise<string | null> {
    if (!this.sessionId) {
      throw this.noSession();
    }

    logger.log(this.networkName, 'Logging in...');

    try {
      const result: GdkAuthHandlerStatus = await this.gdkService.loginUser(
        this.sessionId,
        credentials,
      );

      // Extract wallet hash ID from result
      this.walletHashId =
        (result.result as { wallet_hash_id?: string } | undefined)?.wallet_hash_id || null;

      logger.log(this.networkName, `Login successful. Wallet ID: ${this.walletHashId}`);
      return this.walletHashId;
    } catch (error) {
      logger.error(this.networkName, 'Login failed:', error);
      if (error instanceof GdkError && error.code.includes('unexpected tx balance')) {
        // Let this specific, recoverable corruption signature propagate instead
        // of swallowing it — AppService's connect-time recovery needs the real
        // GdkError intact to recognize it. All other login failures still
        // collapse to null below, unchanged.
        throw error;
      }
      return null;
    }
  }

  /**
   * Get a specific subaccount by pointer
   */
  async getSubaccount(pointer: number): Promise<SubaccountInfo | null> {
    if (!this.sessionId) {
      throw this.noSession();
    }

    try {
      const result = await this.gdkService.getSubaccounts(this.sessionId, false);
      const subaccounts = result.subaccounts || [];

      const subaccount = subaccounts.find(
        (s: { pointer: number; type: string; name: string }) => s.pointer === pointer,
      );
      if (!subaccount) {
        return null;
      }

      return {
        pointer: subaccount.pointer,
        type: subaccount.type,
        name: subaccount.name,
      };
    } catch (error) {
      logger.error(this.networkName, 'Failed to get subaccount:', error);
      return null;
    }
  }

  /**
   * Get all subaccounts (raw GDK response including slip132_extended_pubkey and core_descriptors)
   *
   * Used by watch-only export to access full subaccount data that getSubaccount() strips.
   */
  async getSubaccounts(refresh: boolean = false): Promise<GdkSubaccount[]> {
    if (!this.sessionId) {
      logger.warn(this.networkName, '[getSubaccounts] No session');
      return [];
    }

    try {
      const result = await this.gdkService.getSubaccounts(this.sessionId, refresh);
      const subaccounts = result.subaccounts ?? [];
      logger.debug(
        this.networkName,
        `[getSubaccounts] Returned ${subaccounts.length} subaccount(s)`,
      );
      return subaccounts;
    } catch (error) {
      logger.error(this.networkName, '[getSubaccounts] Error:', error);
      return [];
    }
  }

  /**
   * Refresh wallet state from Electrum. Throws on GDK error (used after custom URL changes).
   */
  async verifyElectrumRefresh(): Promise<void> {
    if (!this.sessionId) {
      throw this.noSession();
    }

    await this.gdkService.getSubaccounts(this.sessionId, true);
  }

  /**
   * Create a SegWit (p2wpkh) subaccount
   */
  async createSegwitSubaccount(): Promise<GdkAuthHandlerStatus | null> {
    if (!this.sessionId) {
      throw this.noSession();
    }

    logger.log(this.networkName, 'Creating SegWit subaccount...');

    try {
      const result = await this.gdkService.createSubaccount(
        this.sessionId,
        'Main Account',
        'p2wpkh',
      );
      return result as GdkAuthHandlerStatus;
    } catch (error) {
      logger.error(this.networkName, 'Failed to create subaccount:', error);
      return null;
    }
  }

  /**
   * Get aggregated balance across all subaccounts
   *
   * Fetches balance for each subaccount and aggregates by asset ID.
   *
   * @returns Balance object with asset IDs as keys and total amounts as values
   *          Example: { "btc": 100000, "6f0279...": 50000 }
   */
  async getBalance(): Promise<Record<string, number> | null> {
    if (!this.sessionId) {
      throw this.noSession();
    }

    try {
      // 1. Get all subaccounts
      const subaccountsResult = await this.gdkService.getSubaccounts(this.sessionId, false);
      const subaccounts = subaccountsResult.subaccounts || [];

      if (subaccounts.length === 0) {
        return {};
      }

      // 2. Fetch balance for each subaccount
      const balancePromises = subaccounts.map((subaccount: { pointer: number }) =>
        this.gdkService.getBalance(this.sessionId!, subaccount.pointer, 0),
      );

      const balanceResults = await Promise.all(balancePromises);

      // 3. Aggregate balances by asset ID
      const aggregatedBalance: Record<string, number> = {};

      for (const result of balanceResults) {
        for (const [assetId, amount] of Object.entries(result)) {
          if (typeof amount === 'number') {
            aggregatedBalance[assetId] = (aggregatedBalance[assetId] || 0) + amount;
          }
        }
      }

      return aggregatedBalance;
    } catch (error) {
      logger.error(this.networkName, 'Failed to get balance:', error);
      return null;
    }
  }

  /**
   * Get transaction history across all subaccounts
   *
   * @param first - Starting index (default: 0)
   * @param count - Number of transactions to fetch per subaccount (default: 1000)
   * @returns Array of GdkTransaction objects from all subaccounts
   */
  async getTransactions(first: number = 0, count: number = 1000): Promise<GdkTransaction[]> {
    if (!this.sessionId) {
      throw this.noSession();
    }

    try {
      const subaccountsResult = await this.gdkService.getSubaccounts(this.sessionId, false);
      const subaccounts = subaccountsResult.subaccounts || [];

      if (subaccounts.length === 0) {
        return [];
      }

      const transactionPromises = subaccounts.map((subaccount: { pointer: number }) =>
        this.gdkService.getTransactions(this.sessionId!, {
          subaccount: subaccount.pointer,
          first,
          count,
        }),
      );

      const transactionResults = await Promise.all(transactionPromises);
      const allTransactions = transactionResults.flat();
      const transactionsWithSwapDetection = detectSwapTransactions(allTransactions);

      logger.log(
        this.networkName,
        `Fetched ${transactionsWithSwapDetection.length} transactions from ${subaccounts.length} subaccount(s)`,
      );
      return transactionsWithSwapDetection;
    } catch (error) {
      logger.error(this.networkName, 'Failed to get transactions:', error);
      if (error instanceof GdkError && error.code.includes('unexpected tx balance')) {
        // GDK's local cache is internally inconsistent for this session (fee
        // calculation can't reconcile inputs/outputs) — surface it so the app
        // can wipe the cache and recover, since this never self-heals otherwise.
        this.emit('cacheCorruption', error);
      }
      return [];
    }
  }

  /**
   * Get previously-used addresses for a single subaccount (paginated).
   *
   * Unlike getTransactions which iterates all subaccounts, this operates on a
   * single subaccount because the Address List UI is scoped to one network/subaccount.
   *
   * @param subaccount - Subaccount pointer; defaults to segwit subaccount
   * @param lastPointer - Cursor from a previous response; omit for the first page
   */
  async getPreviousAddresses(
    subaccount?: number,
    lastPointer?: number,
  ): Promise<GdkPreviousAddressesResult> {
    if (!this.sessionId) {
      throw this.noSession();
    }

    try {
      const subaccountPointer = subaccount ?? (await this.getSegwitSubaccountPointer());
      return await this.gdkService.getPreviousAddresses(this.sessionId, {
        subaccount: subaccountPointer,
        last_pointer: lastPointer,
      });
    } catch (error) {
      logger.error(this.networkName, '[getPreviousAddresses] Error:', error);
      throw error;
    }
  }

  /**
   * Get default connection parameters
   */
  protected getDefaultConnectionParams(): GdkConnectionParams {
    // For Liquid mainnet, enable discounted fees (lower CT fees)
    const isLiquidMainnet = this.networkName === GdkNetworkName.LIQUID_MAINNET;

    return {
      name: this.networkName,
      // discount_fees enables lower confidential transaction fees on Liquid
      // Without this, GDK uses higher default fees
      ...(isLiquidMainnet ? { discount_fees: true } : {}),
    };
  }

  /**
   * Tell GDK to retry now instead of waiting out its reconnect backoff.
   *
   * @returns true on success
   */
  async reconnectHint(hint: 'connect'): Promise<boolean> {
    if (!this.sessionId) {
      logger.warn(this.networkName, 'Cannot send reconnect hint: No session');
      return false;
    }

    try {
      logger.log(this.networkName, `Sending reconnect hint: ${hint}`);
      return await this.gdkService.reconnectHint(this.sessionId, hint);
    } catch (error) {
      logger.error(this.networkName, 'Failed to send reconnect hint:', error);
      return false;
    }
  }

  /** Epoch ms since the session has been proven down, or `null` while it is up or unproven. */
  getDisconnectedSince(): number | null {
    return this.disconnectedSince;
  }

  private setDisconnected(isDisconnected: boolean): void {
    if (isDisconnected === (this.disconnectedSince !== null)) {
      return;
    }
    this.disconnectedSince = isDisconnected ? Date.now() : null;
    this.emit('disconnectedSinceChanged', this.disconnectedSince);
  }

  /**
   * Get current block height
   * Returns the latest block height received from GDK block events
   *
   * @returns Current block height (0 if no blocks received yet)
   */
  getCurrentBlockHeight(): number {
    return this.currentBlockHeight;
  }

  /**
   * Create an unsigned transaction
   *
   * Creates a transaction with specified recipients and fee rate.
   * Returns transaction details including vsize for fee calculation.
   *
   * @param params - Transaction parameters
   * @returns Transaction details including vsize, fee, etc.
   * @example
   * ```typescript
   * const result = await networkService.createTransaction({
   *   addressees: [{ address: 'bc1q...', satoshi: 100000 }],
   *   feeRate: 5, // Sat/vB
   * });
   * console.log('Transaction vsize:', result.transaction_vsize);
   * ```
   */
  async createTransaction(params: {
    addressees: GdkAddressee[];
    feeRate?: number;
    subaccount?: number;
    sendAll?: boolean;
    memo?: string;
  }): Promise<GdkCreateTransactionResult> {
    if (!this.sessionId) {
      throw this.noSession();
    }

    try {
      // Determine which asset we're sending
      // For Bitcoin: 'btc', for Liquid: the asset_id or 'btc' for L-BTC
      const targetAssetId = params.addressees[0]?.asset_id || AssetId.BTC;

      // GDK will not pick a subaccount itself, so the send has to name the one
      // holding UTXOs for this asset.
      logger.log(this.networkName, `Finding subaccount with UTXOs for asset: ${targetAssetId}`);

      const subaccountsResult = await this.gdkService.getSubaccounts(this.sessionId, false);
      const subaccounts = subaccountsResult.subaccounts || [];

      let selectedSubaccount: number | null = null;
      let selectedUtxos: Record<string, GdkUtxo[]> = {};

      // Find the first subaccount that has UTXOs for the target asset
      for (const subaccount of subaccounts) {
        const subaccountUtxos = await this.gdkService.getUnspentOutputs(
          this.sessionId,
          subaccount.pointer,
          0, // num_confs: 0 includes unconfirmed
        );

        // Check if this subaccount has UTXOs for our target asset
        if (subaccountUtxos[targetAssetId] && subaccountUtxos[targetAssetId].length > 0) {
          selectedSubaccount = subaccount.pointer;
          selectedUtxos = subaccountUtxos;
          logger.log(
            this.networkName,
            `Found ${subaccountUtxos[targetAssetId].length} UTXOs in subaccount ${subaccount.pointer}`,
          );
          break;
        }
      }

      if (selectedSubaccount === null) {
        throw new Error(`No UTXOs found for asset ${targetAssetId}`);
      }

      const totalUtxos = Object.values(selectedUtxos).reduce((sum, arr) => sum + arr.length, 0);
      logger.log(
        this.networkName,
        `Using subaccount ${selectedSubaccount} with ${totalUtxos} UTXOs`,
      );

      // Convert fee rate from Sat/vB to sat/kB (GDK uses sat/kB)
      const feeRateKb = params.feeRate ? params.feeRate * VB_PER_KB : undefined;

      // A sweep is expressed per-addressee via is_greedy (GDK then ignores the
      // addressee's satoshi); GDK has no working top-level send_all.
      const txParams: GdkCreateTransactionParams = {
        addressees: params.sendAll
          ? params.addressees.map(addressee => ({ ...addressee, is_greedy: true }))
          : params.addressees,
        fee_rate: feeRateKb,
        subaccount: selectedSubaccount,
        utxos: selectedUtxos,
        memo: params.memo,
      };

      const result = await this.gdkService.createTransaction(this.sessionId, txParams);

      if (result.error) {
        throw new GdkError(result.error);
      }
      if (result.transaction_vsize === undefined) {
        throw new Error('createTransaction returned no vsize');
      }

      logger.log(
        this.networkName,
        `Created transaction: vsize=${result.transaction_vsize}, fee=${result.fee}`,
      );

      return result;
    } catch (error) {
      logger.error(this.networkName, 'Failed to create transaction:', error);
      throw error;
    }
  }

  /**
   * Create a Replace-By-Fee (RBF) transaction
   *
   * Creates a replacement transaction with a higher fee rate.
   * GDK requires UTXOs to be passed explicitly (same as for regular sends).
   * Addressees are derived from the previous_transaction automatically.
   *
   * @param params.previousTransaction - Full GdkTransaction object of the tx being replaced
   * @param params.feeRate - New fee rate in Sat/vB (must be > original)
   * @returns Unsigned replacement transaction
   */
  async createRbfTransaction(params: {
    previousTransaction: GdkTransaction;
    feeRate: number;
  }): Promise<GdkCreateTransactionResult> {
    if (!this.sessionId) {
      throw this.noSession();
    }

    try {
      // Convert fee rate from Sat/vB to sat/kB (GDK uses sat/kB)
      const feeRateKb = params.feeRate * VB_PER_KB;

      logger.log(
        this.networkName,
        `Creating RBF transaction: feeRate=${params.feeRate} Sat/vB (${feeRateKb} sat/kB)`,
      );

      // GDK requires UTXOs even for RBF — find the subaccount holding BTC
      // UTXOs
      const subaccountsResult = await this.gdkService.getSubaccounts(this.sessionId, false);
      const subaccounts = subaccountsResult.subaccounts || [];

      let selectedSubaccount = 0;
      let selectedUtxos: Record<string, GdkUtxo[]> = {};

      for (const subaccount of subaccounts) {
        const subaccountUtxos = await this.gdkService.getUnspentOutputs(
          this.sessionId,
          subaccount.pointer,
          0, // num_confs: 0 includes unconfirmed
        );

        const btcUtxos = subaccountUtxos[AssetId.BTC];
        if (btcUtxos && btcUtxos.length > 0) {
          selectedSubaccount = subaccount.pointer;
          selectedUtxos = subaccountUtxos;
          logger.log(
            this.networkName,
            `RBF: found ${btcUtxos.length} BTC UTXOs in subaccount ${subaccount.pointer}`,
          );
          break;
        }
      }

      const txParams: GdkCreateTransactionParams = {
        addressees: [],
        fee_rate: feeRateKb,
        subaccount: selectedSubaccount,
        utxos: selectedUtxos,
        previous_transaction: params.previousTransaction,
      };

      const result = await this.gdkService.createTransaction(this.sessionId, txParams);

      if (result.error) {
        throw new GdkError(result.error);
      }

      logger.log(
        this.networkName,
        `Created RBF transaction: vsize=${result.transaction_vsize}, fee=${result.fee}`,
      );

      return result;
    } catch (error) {
      logger.error(this.networkName, 'Failed to create RBF transaction:', error);
      throw error;
    }
  }

  /**
   * Sign a transaction
   *
   * For Liquid network, this also blinds the transaction before signing.
   *
   * @param transaction - Transaction object from createTransaction
   * @param isLiquid - Whether this is a Liquid network transaction (requires blinding)
   * @returns Signed transaction object
   */
  async signTransaction(transaction: unknown, isLiquid: boolean = false): Promise<unknown> {
    if (!this.sessionId) {
      throw this.noSession();
    }

    try {
      let txToSign = transaction;

      // For Liquid network, blind the transaction first
      if (isLiquid) {
        logger.log(this.networkName, 'Blinding Liquid transaction...');
        txToSign = await this.gdkService.blindTransaction(this.sessionId, transaction);
        logger.log(this.networkName, 'Transaction blinded successfully');
      }

      // Sign the transaction
      logger.log(this.networkName, 'Signing transaction...');
      const signedTx = await this.gdkService.signTransaction(this.sessionId, txToSign);
      logger.log(this.networkName, 'Transaction signed successfully');

      return signedTx;
    } catch (error) {
      logger.error(this.networkName, 'Failed to sign transaction:', error);
      throw error;
    }
  }

  /**
   * Broadcast a signed transaction to the network
   *
   * `spend` is required because this call is the moment GDK stops counting the spent
   * inputs while it has not yet credited the change. Anything that broadcasts has to say
   * what it did to the wallet, or the balance is wrong until GDK indexes the tx. The
   * descriptor is re-emitted as-is apart from the signed hex filled in below; this layer
   * does not interpret it.
   *
   * @param transaction - Signed transaction object from signTransaction
   * @param spend - What this broadcast removes from the wallet
   * @returns Transaction result with txhash/txid
   */
  async sendTransaction(
    transaction: unknown,
    spend: BroadcastSpend,
  ): Promise<GdkSendTransactionResult> {
    if (!this.sessionId) {
      throw this.noSession();
    }

    const rawHex = spend.rawHex ?? (transaction as { transaction?: string } | null)?.transaction;

    try {
      logger.log(this.networkName, 'Broadcasting transaction...');
      const result = await this.gdkService.sendTransaction(this.sessionId, transaction);

      const txId = result?.txhash || result?.txid;
      if (!txId) {
        throw new Error('Broadcast returned no txid');
      }
      logger.log(this.networkName, `Transaction broadcast successful: ${txId}`);

      // The signed reply carries the tx hex, and outpoints parsed from it are the only
      // fallback when the create reply had no transaction_inputs. Filling it here rather
      // than at each call site means a caller cannot omit it by forgetting.
      this.emit('broadcast', { txHash: txId, spend: { ...spend, rawHex } });

      return result;
    } catch (error) {
      const txId = duplicateBroadcastTxId(
        error,
        rawHex,
        this.networkName === GdkNetworkName.LIQUID_MAINNET ||
          this.networkName === GdkNetworkName.LIQUID_TESTNET,
      );
      if (txId) {
        logger.log(this.networkName, `Transaction was already broadcast: ${txId}`);
        this.emit('broadcast', { txHash: txId, spend: { ...spend, rawHex } });
        return { txhash: txId };
      }
      logger.error(this.networkName, 'Failed to broadcast transaction:', error);
      throw error;
    }
  }

  /**
   * Get all unspent outputs (UTXOs) for all subaccounts
   *
   * Returns UTXOs with blinding factors required for atomic swaps.
   *
   * @param numConfs - Minimum confirmations (default: 0)
   * @returns UTXOs object with asset IDs as keys
   */
  async getUnspentOutputs(numConfs: number = 0): Promise<Record<string, GdkUtxo[]>> {
    if (!this.sessionId) {
      throw this.noSession();
    }

    try {
      // Get all subaccounts
      const subaccountsResult = await this.gdkService.getSubaccounts(this.sessionId, false);
      const subaccounts = subaccountsResult.subaccounts || [];

      // Each subaccount is an independent auth-handler round trip — fetch in
      // parallel, as getBalance already does.
      const results = await Promise.all(
        subaccounts.map(subaccount =>
          this.gdkService.getUnspentOutputs(this.sessionId!, subaccount.pointer, numConfs),
        ),
      );

      // Aggregate UTXOs from all subaccounts, merged by asset ID
      const allUtxos: Record<string, GdkUtxo[]> = {};
      for (const subaccountUtxos of results) {
        for (const [assetId, utxos] of Object.entries(subaccountUtxos)) {
          if (!allUtxos[assetId]) {
            allUtxos[assetId] = [];
          }
          allUtxos[assetId].push(...utxos);
        }
      }

      return allUtxos;
    } catch (error) {
      logger.error(this.networkName, 'Failed to get unspent outputs:', error);
      throw error;
    }
  }

  /**
   * Sign a PSET (Partially Signed Elements Transaction)
   *
   * Signs a PSET with the wallet's private keys.
   * Used for atomic swaps on Liquid network.
   *
   * @param psbt - Base64-encoded PSET string
   * @param utxos - UTXOs object from getUnspentOutputs
   * @returns Object with signed PSET: { psbt: "base64-signed-pset" }
   */
  async signPsbt(psbt: string, utxos: Record<string, GdkUtxo[]>): Promise<{ psbt: string }> {
    if (!this.sessionId) {
      throw this.noSession();
    }

    try {
      logger.log(this.networkName, 'Signing PSET...');
      const result = await this.gdkService.signPsbt(this.sessionId, psbt, utxos);
      logger.log(this.networkName, 'PSET signed successfully');
      return result;
    } catch (error) {
      logger.error(this.networkName, 'Failed to sign PSET:', error);
      throw error;
    }
  }

  /**
   * Get details about a PSET
   *
   * Analyzes a PSET and returns transaction details.
   * Used to verify PSET before signing.
   *
   * @param psbt - Base64-encoded PSET string
   * @param utxos - UTXOs object from getUnspentOutputs
   * @returns Transaction details object
   */
  async getPsbtDetails(psbt: string, utxos: Record<string, GdkUtxo[]>): Promise<GdkPsbtDetails> {
    if (!this.sessionId) {
      throw this.noSession();
    }

    try {
      logger.log(this.networkName, 'Getting PSET details...');
      const result = await this.gdkService.getPsbtDetails(this.sessionId, psbt, utxos);
      logger.log(this.networkName, 'Got PSET details');
      return result;
    } catch (error) {
      logger.error(this.networkName, 'Failed to get PSET details:', error);
      throw error;
    }
  }

  /**
   * Check if session exists and is logged in
   */
  isLoggedIn(): boolean {
    return this.sessionId !== null && this.walletHashId !== null;
  }

  /**
   * Check if session exists
   */
  hasSession(): boolean {
    return this.sessionId !== null;
  }

  /**
   * Get current session ID
   */
  getSessionId(): string | null {
    return this.sessionId;
  }

  /**
   * Get wallet hash ID
   */
  getWalletHashId(): string | null {
    return this.walletHashId;
  }

  /**
   * Validate address using GDK
   *
   * Uses GDK's native address validation for Bitcoin and Liquid networks
   *
   * @param address - Address to validate
   * @returns true if address is valid for this network, false otherwise
   */
  async isValidAddress(address: string): Promise<boolean> {
    if (!this.sessionId) {
      logger.warn(this.networkName, 'Cannot validate address: No session');
      return false;
    }

    try {
      return await this.gdkService.validateAddress(this.sessionId, address);
    } catch (error) {
      logger.error(this.networkName, 'Address validation error:', error);
      return false;
    }
  }

  /**
   * Get the default SegWit (p2wpkh) subaccount pointer
   *
   * Finds the first subaccount of type 'p2wpkh' which gives bc1q... addresses.
   * Falls back to subaccount 0 if not found.
   *
   * @returns Subaccount pointer for p2wpkh, or 0 as fallback
   */
  async getSegwitSubaccountPointer(): Promise<number> {
    if (!this.sessionId) {
      return 0;
    }

    try {
      const subaccountsResult = await this.gdkService.getSubaccounts(this.sessionId, false);
      const subaccounts = subaccountsResult.subaccounts || [];

      // Find p2wpkh subaccount (gives bc1q... addresses)
      const segwitSubaccount = subaccounts.find(
        (s: { type: string; pointer: number }) => s.type === 'p2wpkh',
      );
      if (segwitSubaccount) {
        logger.debug(
          this.networkName,
          `[getSegwitSubaccountPointer] Found p2wpkh at pointer ${segwitSubaccount.pointer}`,
        );
        return segwitSubaccount.pointer;
      }

      // Fallback to first subaccount
      logger.warn(
        this.networkName,
        '[getSegwitSubaccountPointer] No p2wpkh subaccount found, using 0',
      );
      return 0;
    } catch (error) {
      logger.error(this.networkName, '[getSegwitSubaccountPointer] Error:', error);
      return 0;
    }
  }

  /**
   * Get a receive address for this network
   *
   * Generates a new receive address or returns the last unused address.
   * By default, uses the SegWit (p2wpkh) subaccount for bc1q... addresses.
   *
   * @param subaccount - Subaccount pointer (default: auto-detect p2wpkh)
   * @returns Address details with address string, or null on error
   * @example
   * ```typescript
   * const result = await networkService.getReceiveAddress();
   * if (result) {
   *   console.log('Receive address:', result.address); // bc1q...
   * }
   * ```
   */
  async getReceiveAddress(
    subaccount?: number,
  ): Promise<{ address: string; pointer?: number; branch?: number } | null> {
    // Auto-detect p2wpkh subaccount if not specified
    const subaccountPointer = subaccount ?? (await this.getSegwitSubaccountPointer());

    logger.log(this.networkName, `[getReceiveAddress] START - subaccount: ${subaccountPointer}`);

    if (!this.sessionId) {
      logger.warn(this.networkName, '[getReceiveAddress] FAILED - No session available');
      return null;
    }

    logger.debug(
      this.networkName,
      `[getReceiveAddress] Session ID: ${this.sessionId.substring(0, 8)}...`,
    );

    try {
      logger.log(this.networkName, '[getReceiveAddress] Calling GdkService.getReceiveAddress...');
      const result = await this.gdkService.getReceiveAddress(this.sessionId, subaccountPointer);

      if (result && result.address) {
        logger.log(this.networkName, `[getReceiveAddress] SUCCESS`);
        logger.log(
          this.networkName,
          `[getReceiveAddress] Pointer: ${result.pointer}, Branch: ${result.branch}`,
        );
      } else {
        logger.warn(this.networkName, '[getReceiveAddress] Empty result from GdkService');
      }

      return result;
    } catch (error) {
      logger.error(this.networkName, '[getReceiveAddress] ERROR:', error);
      return null;
    }
  }

  /**
   * Remove and delete the locally persisted GDK cache for this network's session.
   * Must be called before destroy() — GDK only performs the actual removal
   * after GA_destroy_session runs.
   */
  async removeAccount(): Promise<void> {
    if (!this.sessionId) {
      throw this.noSession();
    }

    await this.gdkService.removeAccount(this.sessionId);
  }

  /**
   * Destroy the GDK session. The GDK subscription and listeners stay for the next session.
   */
  async destroy(): Promise<void> {
    // Destroy GDK session
    if (this.sessionId) {
      // Cleared before the native call so the dying session's `disconnected` event is filtered out.
      const sessionId = this.sessionId;
      this.sessionId = null;
      this.walletHashId = null;
      await this.gdkService.destroySession(sessionId);
      logger.log(this.networkName, 'Session destroyed');
    }
    this.setDisconnected(false);
  }
}
