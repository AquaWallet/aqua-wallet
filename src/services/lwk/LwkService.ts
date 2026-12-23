/**
 * LWK Service
 *
 * Singleton service for the Liquid Wallet Kit (LWK).
 * Provides Liquid-specific functionality including:
 * - Wallet sync via Electrum
 * - PSET signing
 * - Payjoin (Taxi) operations
 * - Unblinded UTXO access for atomic swaps
 * - Chip sweeps (spending a Bitcoin Chip's Liquid outputs with the chip's key)
 *
 * Architecture:
 * - Uses the aqua-neo-lwk uniffi bindings. Heavy calls (scan, broadcast, wallet open,
 *   signing, taxi build, chip sweep build) go through the injected async wrappers
 *   (`*Async`) and run on Rust background threads; the JS thread only awaits.
 * - All native operations are serialized through a private FIFO queue: concurrent syncs
 *   coalesce, multi-step sequences (login, taxi build, chip sweep build) run as atomic
 *   units, and logout drains the queue before destroying native handles (sled DB lock
 *   safety). `finalizePset` is an exception, see there.
 * - Gets CT descriptor from GDK for wallet initialization
 * - Shares the same mnemonic as GDK wallet
 */

import {
  Address,
  Network,
  WolletDescriptor,
  Mnemonic,
  Signer,
  Pset,
  Transaction,
  ChipSweepBuild_Tags,
  TaxiBuild_Tags,
  createWolletAsync,
  createElectrumClientAsync,
} from 'aqua-neo-lwk';
import type {
  NetworkInterface,
  WolletInterface,
  SignerInterface,
  ElectrumClientInterface,
  WolletDescriptorInterface,
  PsetInterface,
} from 'aqua-neo-lwk';

import { LIQUID_DEFAULT_FEE_RATE } from '../fee/constants';
import { blindingDataFromSecrets } from '../transactions/transactionUtils';
import { AssetLiquidId } from '../wallet/types';

import {
  LwkNetworkType,
  type LwkInitStatus,
  type LwkWalletState,
  type LwkUpdate,
  type UnblindedUtxo,
  type PsetSignOptions,
  type ChipSweepBuildResult,
  type ChipSweepParams,
  type TaxiBuildResult,
  type ExplicitSendParams,
  type ExplicitSendTx,
} from './LwkTypes';

import { getElectrumConfig, getLbtcAssetId, LWK_DATABASE_DIR } from './LwkConfig';
import type { ElectrumConfig } from './LwkConfig';

import { LwkServiceError, LwkErrorType, wrapLwkError } from './LwkError';

import { logger } from '../../utils/logger';
import { ObservableManager } from '../../utils/observable';
import type { IObservable, Observer } from '../../utils/observable';

const LOG_TAG = 'LwkService';

type DescriptorSource = 'descriptor' | 'mnemonic';

// A Wollet left to GC keeps its sled DB locked, and the next login fails.
function destroyNative(handle: unknown, label: string): void {
  const started = Date.now();
  try {
    (handle as { uniffiDestroy?: () => void } | null)?.uniffiDestroy?.();
  } catch (error) {
    logger.warn(LOG_TAG, `${label} destroy failed:`, error);
  }
  logger.debug(LOG_TAG, `${label} destroyed (${Date.now() - started}ms)`);
}

class LwkService implements IObservable<LwkUpdate> {
  private readonly observable = new ObservableManager<LwkUpdate>(LOG_TAG, () => ({
    status: this.getStatus(),
    walletState: this.getWalletState(),
  }));

  subscribe(observer: Observer<LwkUpdate>): () => void {
    return this.observable.subscribe(observer);
  }

  private _network: NetworkInterface | null = null;
  private _wollet: WolletInterface | null = null;
  private _signer: SignerInterface | null = null;
  private _electrumClient: ElectrumClientInterface | null = null;
  private _electrumConfig: ElectrumConfig | null = null;
  private _electrumConnect: Promise<void> | null = null;
  /** Bumped at login and logout, so a connect that outlives its login is recognised on arrival. */
  private _loginGeneration = 0;
  private _descriptor: WolletDescriptorInterface | null = null;
  private _descriptorString: string | null = null;
  private _networkType: LwkNetworkType = LwkNetworkType.MAINNET;
  private _baseDatabasePath: string | null = null;
  private _isInitialized = false;
  private _isLoggedIn = false;
  private _loggedInWithDescriptor = false;
  private _loggedInWalletId: string | null = null;
  private _isSyncing = false;
  private _lastSyncTime: number | null = null;
  private _cachedBalance: Map<AssetLiquidId, bigint> | null = null;
  private _customElectrumUrl: string | null = null;
  private _initError: Error | null = null;

  /**
   * Tail of the FIFO serializing native LWK operations.
   *
   * The queue guarantees: no two native operations overlap, multi-step sequences run as
   * atomic units, and logout (native handle destroy) never runs while a scan/build is in
   * flight. Handle null-checks belong INSIDE the queued task — a queued logout may have
   * run between enqueue and execution.
   */
  private _queue: Promise<unknown> = Promise.resolve();

  /** Enqueue a native operation. FIFO; a rejected task never poisons the queue. */
  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = this._queue.then(
      () => task(),
      () => task(), // previous op failed — still run this one
    );
    this._queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  /** In-flight sync shared by concurrent syncWallet() callers (coalescing). */
  private _syncPromise: Promise<void> | null = null;

  /**
   * Initialize the LWK library (synchronous)
   *
   * Creates the Network object and sets up the database path.
   * Must be called before login.
   *
   * @param networkType - LwkNetworkType.MAINNET or LwkNetworkType.TESTNET
   * @param databasePath - Path to store LWK wallet data
   */
  initialize(networkType: LwkNetworkType, databasePath: string): void {
    if (this._isInitialized) {
      logger.warn(LOG_TAG, 'LWK already initialized');
      return;
    }

    this._initError = null;

    try {
      this._network =
        networkType === LwkNetworkType.MAINNET ? Network.mainnet() : Network.testnet();
      this._networkType = networkType;
      this._baseDatabasePath = `${databasePath}/${LWK_DATABASE_DIR}`;

      logger.log(LOG_TAG, `Using base data directory: ${this._baseDatabasePath}`);

      this._isInitialized = true;
      this.notifyListeners();
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to initialize LWK:', error);
      this._initError = wrapLwkError(error);
      this.notifyListeners();
    }
  }

  /**
   * Login with mnemonic and CT descriptor from GDK
   *
   * Creates the Wollet (watch-only wallet) and Signer for signing operations.
   * The CT descriptor comes from GDK's getCredentials() call.
   *
   * Login failures are latched into `_initError` (read by checkLoginStatus), matching the
   * pre-async contract — the returned promise resolves either way.
   *
   * @param mnemonic - The wallet mnemonic (same as GDK)
   * @param ctDescriptor - Confidential Transactions descriptor from GDK
   * @param walletId - Unique wallet identifier (used as database subdirectory)
   */
  loginWithDescriptor(mnemonic: string, ctDescriptor: string, walletId: string): Promise<void> {
    return this.performLogin(mnemonic, walletId, 'descriptor', () => {
      this._descriptor = new WolletDescriptor(ctDescriptor);
      this._descriptorString = ctDescriptor;
    });
  }

  /**
   * Login using the signer's built-in descriptor
   *
   * Alternative login method that derives the descriptor from the mnemonic
   * using SLIP77 (standard Liquid wallet derivation).
   *
   * @param mnemonic - The wallet mnemonic
   * @param walletId - Unique wallet identifier (used as database subdirectory)
   */
  loginWithMnemonic(mnemonic: string, walletId: string): Promise<void> {
    return this.performLogin(mnemonic, walletId, 'mnemonic', signer => {
      this._descriptor = signer.wpkhSlip77Descriptor();
      this._descriptorString = this._descriptor.toString();
    });
  }

  /**
   * Override the Electrum server URL for the next login (Liquid only).
   * Pass null to revert to the default elements-mainnet.blockstream.info:50002.
   */
  setCustomElectrumUrl(url: string | null): void {
    this._customElectrumUrl = url;
  }

  /**
   * Check login status and throw if there was an error.
   * Valid once the login promise has resolved (callers await login first).
   */
  checkLoginStatus(): void {
    if (this._initError) {
      throw this._initError;
    }
  }

  private performLogin(
    mnemonic: string,
    walletId: string,
    descriptorSource: DescriptorSource,
    setupDescriptor: (signer: SignerInterface) => void,
  ): Promise<void> {
    return this.enqueue(async () => {
      if (!this._isInitialized) {
        this._initError = new LwkServiceError(
          LwkErrorType.NOT_INITIALIZED,
          'LWK not initialized. Call initialize() first.',
        );
        this.notifyListeners();
        return;
      }

      if (this._isLoggedIn) {
        logger.warn(LOG_TAG, 'LWK already logged in');
        return;
      }

      this._initError = null;
      // Steps before this take the phrase as input, so their error text could echo it.
      let descriptorReady = false;

      try {
        logger.log(LOG_TAG, 'Logging in to LWK...');

        logger.debug(LOG_TAG, 'Creating Mnemonic...');
        const mnemonicObj = new Mnemonic(mnemonic);

        logger.debug(LOG_TAG, 'Creating Signer...');
        this._signer = new Signer(mnemonicObj, this._network!);

        logger.debug(LOG_TAG, 'Setting up descriptor...');
        setupDescriptor(this._signer);
        descriptorReady = true;

        const walletDbPath = `${this._baseDatabasePath}/${walletId}`;
        logger.debug(LOG_TAG, `Creating Wollet (db: ${walletDbPath})...`);
        // Off-thread: opens/creates the persisted wallet store (disk-heavy for large wallets)
        this._wollet = await createWolletAsync(this._network!, this._descriptor!, walletDbPath);
        logger.debug(LOG_TAG, 'Wollet created');

        this._electrumConfig = this.electrumConfigForLogin();
        this._loginGeneration += 1;
        this._isLoggedIn = true;
        this._loggedInWithDescriptor = descriptorSource === 'descriptor';
        this._loggedInWalletId = walletId;
        logger.log(LOG_TAG, '✓ LWK logged in');
        this.notifyListeners();
      } catch (error) {
        const loginError = wrapLwkError(error, 'login');
        if (descriptorReady) {
          logger.error(LOG_TAG, `Failed to login to LWK: ${loginError.type}`, loginError.message);
        } else {
          logger.error(LOG_TAG, `Failed to login to LWK: ${loginError.type}`);
        }
        destroyNative(this._wollet, 'Wollet');
        destroyNative(this._signer, 'Signer');
        destroyNative(this._descriptor, 'Descriptor');
        this._signer = null;
        this._descriptor = null;
        this._descriptorString = null;
        this._wollet = null;
        this._electrumConfig = null;
        this._initError = loginError;
        this.notifyListeners();
      }
    });
  }

  private electrumConfigForLogin(): ElectrumConfig {
    const defaultConfig = getElectrumConfig(this._networkType);
    const customUrl = this._customElectrumUrl;
    if (!customUrl) {
      return defaultConfig;
    }
    let tls = defaultConfig.tls;
    if (customUrl.startsWith('http://')) tls = false;
    if (customUrl.startsWith('https://')) tls = true;
    return { url: customUrl, tls, validateDomain: defaultConfig.validateDomain };
  }

  /** Outside the queue: a silent server holds the connect for minutes (no connect timeout). */
  private connectElectrum(): Promise<void> {
    const config = this._electrumConfig;
    if (!config) {
      return Promise.reject(
        new LwkServiceError(LwkErrorType.NOT_LOGGED_IN, 'LWK not logged in. Call login first.'),
      );
    }
    if (this._electrumConnect) {
      return this._electrumConnect;
    }

    logger.debug(LOG_TAG, `Connecting to Electrum ${config.url}...`);
    const generation = this._loginGeneration;
    const connect = createElectrumClientAsync(config.url, config.tls, config.validateDomain).then(
      client => {
        if (this._loginGeneration !== generation) {
          destroyNative(client, 'ElectrumClient');
          throw new LwkServiceError(
            LwkErrorType.NOT_LOGGED_IN,
            'LWK not logged in. Call login first.',
          );
        }
        this._electrumClient = client;
        logger.debug(LOG_TAG, 'Electrum connected');
      },
      error => {
        const connectError = wrapLwkError(error, 'electrum');
        logger.error(
          LOG_TAG,
          `Failed to connect to Electrum: ${connectError.type}`,
          connectError.message,
        );
        throw connectError;
      },
    );
    this._electrumConnect = connect;
    const clear = () => {
      if (this._electrumConnect === connect) this._electrumConnect = null;
    };
    connect.then(clear, clear);
    return connect;
  }

  /**
   * Logout and clean up resources.
   *
   * Enqueued: the FIFO drain guarantees no scan/build is in flight when the native handles
   * are destroyed — required before the caller deletes the wallet's sled DB directory.
   */
  logout(): Promise<void> {
    return this.enqueue(async () => this.performLogoutSync());
  }

  private performLogoutSync(): void {
    logger.log(LOG_TAG, 'Logging out of LWK...');

    const t0 = Date.now();
    destroyNative(this._wollet, 'Wollet');
    destroyNative(this._electrumClient, 'ElectrumClient');
    destroyNative(this._signer, 'Signer');
    destroyNative(this._descriptor, 'Descriptor');

    this._signer = null;
    this._wollet = null;
    this._electrumClient = null;
    this._loginGeneration += 1;
    this._electrumConfig = null;
    this._electrumConnect = null;
    this._syncPromise = null;
    this._descriptor = null;
    this._descriptorString = null;
    this._lastSyncTime = null;
    this._cachedBalance = null;
    this._customElectrumUrl = null;
    this._isLoggedIn = false;
    this._loggedInWithDescriptor = false;
    this._loggedInWalletId = null;
    this._initError = null;

    logger.log(LOG_TAG, `✓ LWK logged out (total: ${Date.now() - t0}ms)`);
    this.notifyListeners();
  }

  /**
   * Sync the wallet with the Electrum server.
   *
   * The full scan runs on a Rust background thread; concurrent callers (e.g. a burst of GDK
   * transaction events) coalesce onto the same in-flight promise.
   */
  async syncWallet(): Promise<void> {
    if (this._syncPromise) {
      return this._syncPromise;
    }
    const sync = this.connectAndSync();
    this._syncPromise = sync;
    const clear = () => {
      if (this._syncPromise === sync) this._syncPromise = null;
    };
    sync.then(clear, clear);
    return sync;
  }

  /** With a client in hand the scan is queued at once, so a logout requested after it waits for it. */
  private async connectAndSync(): Promise<void> {
    if (!this._electrumClient) {
      await this.connectElectrum();
    }
    return this.enqueue(() => this.performSync());
  }

  private async performSync(): Promise<void> {
    const wollet = this._wollet;
    const electrumClient = this._electrumClient;
    if (!this._isLoggedIn || !wollet || !electrumClient) {
      throw new LwkServiceError(LwkErrorType.NOT_LOGGED_IN, 'LWK not logged in. Call login first.');
    }

    this._isSyncing = true;
    this.notifyListeners();
    try {
      logger.log(LOG_TAG, 'Syncing wallet...');

      const update = await electrumClient.fullScanAsync(wollet);

      if (update) {
        await wollet.applyUpdateAsync(update);
        logger.debug(LOG_TAG, 'Update applied to wallet');
      } else {
        logger.debug(LOG_TAG, 'No updates from server');
      }

      this._cachedBalance = (await wollet.balanceAsync()) as Map<AssetLiquidId, bigint>;
      this._lastSyncTime = Date.now();

      logger.log(LOG_TAG, '✓ Wallet synced');
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to sync wallet:', error);
      throw wrapLwkError(error, 'sync');
    } finally {
      this._isSyncing = false;
      this.notifyListeners();
    }
  }

  /**
   * Get wallet balance
   *
   * Returns a Map of Liquid asset IDs to balances (in satoshis/smallest unit).
   *
   * @returns Balance map, the cached balance on error, or null if not logged in
   */
  async getBalance(): Promise<Map<AssetLiquidId, bigint> | null> {
    return this.enqueue(async () => {
      const wollet = this._wollet;
      if (!this._isLoggedIn || !wollet) {
        return null;
      }

      try {
        return (await wollet.balanceAsync()) as Map<AssetLiquidId, bigint>;
      } catch (error) {
        logger.error(LOG_TAG, 'Failed to get balance:', error);
        return this._cachedBalance;
      }
    });
  }

  /**
   * Last-synced balance snapshot (no native call). For sync consumers/UI.
   */
  getCachedBalance(): Map<AssetLiquidId, bigint> | null {
    return this._cachedBalance;
  }

  /**
   * Get a receive address
   *
   * @param index - Address index (optional, uses next unused if not specified)
   * @returns Address string and index
   */
  async getAddress(index?: number): Promise<{ address: string; index: number } | null> {
    return this.enqueue(async () => {
      const wollet = this._wollet;
      if (!this._isLoggedIn || !wollet) {
        return null;
      }

      try {
        const result = await wollet.addressAsync(index);
        return {
          address: result.address().toString(),
          index: result.index(),
        };
      } catch (error) {
        logger.error(LOG_TAG, 'Failed to get address:', error);
        return null;
      }
    });
  }

  /**
   * Get unblinded UTXOs for swap operations
   *
   * Returns all unspent outputs with their unblinded values, asset IDs, and blinding
   * factors. One native call (batched in Rust) — no per-UTXO accessor round-trips.
   */
  async getUnblindedUtxos(): Promise<UnblindedUtxo[]> {
    return this.enqueue(async () => {
      const wollet = this._wollet;
      if (!this._isLoggedIn || !wollet) {
        throw new LwkServiceError(
          LwkErrorType.NOT_LOGGED_IN,
          'LWK not logged in. Call login first.',
        );
      }

      try {
        const utxos = await wollet.utxosFlatAsync();
        return utxos.map(utxo => ({
          txid: utxo.txid,
          vout: utxo.vout,
          assetId: utxo.asset,
          value: utxo.value,
          assetBf: utxo.assetBf,
          valueBf: utxo.valueBf,
          address: utxo.address,
          scriptPubkey: utxo.scriptPubkey,
          height: utxo.height,
        }));
      } catch (error) {
        logger.error(LOG_TAG, 'Failed to get unblinded UTXOs:', error);
        throw wrapLwkError(error);
      }
    });
  }

  /**
   * Sign a PSET (Partially Signed Elements Transaction)
   *
   * @param psetBase64 - Base64-encoded PSET string
   * @param options - Signing options
   * @returns Signed PSET as base64 string
   */
  async signPset(psetBase64: string, options?: PsetSignOptions): Promise<string> {
    return this.enqueue(async () => {
      const signer = this._signer;
      const wollet = this._wollet;
      if (!this._isLoggedIn || !signer || !wollet) {
        throw new LwkServiceError(
          LwkErrorType.NOT_LOGGED_IN,
          'LWK not logged in. Call login first.',
        );
      }

      try {
        logger.log(LOG_TAG, 'Signing PSET...');

        // signAsync()/finalizeAsync() return PsetInterface; type the handle accordingly so
        // the reassignment type-checks. toString() (base64, via the Pset Display impl) is
        // available on the concrete instance at runtime.
        let pset: PsetInterface = new Pset(psetBase64);
        pset = await signer.signAsync(pset);

        if (options?.finalize) {
          pset = await wollet.finalizeAsync(pset);
        }

        logger.log(LOG_TAG, '✓ PSET signed');
        return pset.toString();
      } catch (error) {
        logger.error(LOG_TAG, 'Failed to sign PSET:', error);
        throw wrapLwkError(error, 'sign');
      }
    });
  }

  /**
   * Finalize a PSET that already has partial signatures (e.g. after GDK `signPsbt`).
   *
   * Turns per-input partial sigs into spendable script data (`final_script_sig` /
   * `final_script_witness`). Needed when a signer leaves inputs incomplete — common
   * if the PSET also has inputs owned by other parties and finalize ran with
   * `allow_partial`.
   *
   * Outside the queue: finalizing reads no wallet state and takes the native wallet lock only
   * for the call, while a full scan can hold the queue for minutes and a market swap's quote
   * lives ~40 s. The native call clones the wallet pointer before its first await, so a
   * logout meanwhile cannot free the wallet under it; keep no await between reading `_wollet`
   * and the call.
   */
  async finalizePset(psetBase64: string): Promise<string> {
    const wollet = this._wollet;
    if (!this._isLoggedIn || !wollet) {
      throw new LwkServiceError(LwkErrorType.NOT_LOGGED_IN, 'LWK not logged in. Call login first.');
    }

    try {
      logger.log(LOG_TAG, 'Finalizing PSET...');
      const finalized = await wollet.finalizeAsync(new Pset(psetBase64));
      logger.log(LOG_TAG, '✓ PSET finalized');
      return finalized.toString();
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to finalize PSET:', error);
      throw wrapLwkError(error, 'finalize');
    }
  }

  /**
   * Extract a transaction from a finalized PSET
   *
   * CPU-light (parse + extract, no network/disk) — stays a direct synchronous call.
   *
   * @param psetBase64 - Base64-encoded finalized PSET
   * @returns Hex-encoded transaction
   */
  extractTransaction(psetBase64: string): string {
    try {
      const pset = new Pset(psetBase64);
      const tx = pset.extractTx();
      return tx.toString();
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to extract transaction:', error);
      throw wrapLwkError(error);
    }
  }

  /**
   * Broadcast a transaction via Electrum
   *
   * @param txHex - Hex-encoded transaction
   * @returns Transaction ID
   */
  async broadcastTransaction(txHex: string): Promise<string> {
    if (!this._electrumClient) {
      await this.connectElectrum();
    }
    return this.enqueue(async () => {
      const electrumClient = this._electrumClient;
      if (!electrumClient) {
        throw new LwkServiceError(
          LwkErrorType.NOT_LOGGED_IN,
          'LWK not logged in. Call login first.',
        );
      }

      try {
        logger.log(LOG_TAG, 'Broadcasting transaction...');

        const tx = new Transaction(txHex);
        const txid = await electrumClient.broadcastAsync(tx);

        logger.log(LOG_TAG, `✓ Transaction broadcast: ${txid.toString()}`);
        return txid.toString();
      } catch (error) {
        logger.error(LOG_TAG, 'Failed to broadcast transaction:', error);
        throw wrapLwkError(error, 'broadcast');
      }
    });
  }

  /**
   * The wallet a spend may use: the caller's own, opened from the GDK descriptor (GDK does not
   * track a mnemonic wallet's coins, so the app does not show them) and synced at least once.
   */
  private spendingWallet(
    walletId: string,
    errorType: LwkErrorType,
    label: string,
  ): { wollet: WolletInterface; signer: SignerInterface } {
    const wollet = this._wollet;
    const signer = this._signer;
    if (!this._isLoggedIn || !wollet || !signer) {
      throw new LwkServiceError(LwkErrorType.NOT_LOGGED_IN, 'LWK not logged in. Call login first.');
    }
    if (this._loggedInWalletId !== walletId) {
      throw new LwkServiceError(errorType, `${label}: LWK is logged in to another wallet`);
    }
    if (!this._loggedInWithDescriptor) {
      throw new LwkServiceError(
        errorType,
        `${label}: the wallet was opened from the mnemonic, not the GDK descriptor`,
      );
    }
    if (!this.hasSyncedOnce()) {
      throw new LwkServiceError(errorType, `${label}: the wallet has not finished its first sync`);
    }
    return { wollet, signer };
  }

  /**
   * Build a SideSwap Taxi (payjoin) transaction on the already-synced wallet.
   *
   * One native call: `buildTaxiTxAsync` performs buildPayjoinTx (coin-select + SideSwap
   * Start/Sign round-trip + blinded coinjoin PSET + server-signature merge) and then
   * `addDetails → sign → finalize → extract` inside a single Rust blocking task, so the
   * contractual sequence can never interleave with a concurrent sync.
   *
   * @returns broadcast-ready tx hex + the L-BTC network fee and L-USDt fee for review, or
   * `unapprovedSpend` when the build would take more from the wallet than the send (nothing signed)
   */
  async buildTaxiTransaction(params: {
    amount: number; // L-USDt smallest units
    address: string;
    assetId: AssetLiquidId; // L-USDt liquid asset id
    sendAll: boolean;
    walletId: string;
  }): Promise<TaxiBuildResult> {
    return this.enqueue(async () => {
      const { wollet, signer } = this.spendingWallet(
        params.walletId,
        LwkErrorType.PAYJOIN_FAILED,
        'taxi',
      );

      try {
        logger.log(LOG_TAG, `Building taxi (payjoin) tx: ${params.amount} ${params.assetId}`);

        const build = await wollet.buildTaxiTxAsync(
          signer,
          BigInt(params.amount),
          params.address,
          params.assetId,
          params.sendAll,
        );

        switch (build.tag) {
          case TaxiBuild_Tags.Signed:
            return {
              kind: 'signed',
              txHex: build.inner.txHex,
              networkFee: Number(build.inner.networkFee),
              assetFee: Number(build.inner.assetFee),
              blindingData: blindingDataFromSecrets(build.inner.unblindedOutputs),
            };
          case TaxiBuild_Tags.UnapprovedSpend:
            return {
              kind: 'unapprovedSpend',
              assetId: build.inner.asset,
              amount: Number(build.inner.amount),
            };
        }
      } catch (error) {
        logger.error(LOG_TAG, 'Failed to build taxi transaction:', error);
        throw wrapLwkError(error, 'payjoin');
      }
    });
  }

  /**
   * Sweep a chip's Liquid outputs to `recipient` in one native call, the fee paid from this
   * wallet's L-BTC. Returns the signed transaction; nothing is broadcast.
   *
   * Refused on a wallet opened from the mnemonic (GDK does not track its coins, so the fee
   * would come from coins the app does not show), before the first sync (the wallet would
   * look empty and report `insufficientFee`) and when `walletId` is not the wallet LWK is logged
   * in to (its L-BTC would pay for a sweep into another wallet).
   */
  async buildChipSweep(params: ChipSweepParams): Promise<ChipSweepBuildResult> {
    return this.enqueue(async () => {
      const { wollet, signer } = this.spendingWallet(
        params.walletId,
        LwkErrorType.CHIP_SWEEP_FAILED,
        'chip sweep',
      );

      // Exact-length copy (the caller's array may be a view into a larger buffer); the caller's key
      // stays intact for a retry. The fill below clears only this copy: ubrn lowers the key into a
      // fresh ArrayBuffer that nobody zeroes.
      const keyCopy = new Uint8Array(params.chipKey);
      try {
        logger.log(LOG_TAG, `Building chip sweep: ${params.inputs.length} chip outputs`);

        const build = await wollet.buildChipSweepTxAsync(
          signer,
          keyCopy.buffer,
          params.inputs,
          params.recipient,
          LIQUID_DEFAULT_FEE_RATE,
        );

        switch (build.tag) {
          case ChipSweepBuild_Tags.Signed:
            logger.log(LOG_TAG, '✓ Chip sweep built');
            return {
              kind: 'signed',
              txHex: build.inner.txHex,
              txid: build.inner.txid,
              fee: Number(build.inner.fee),
            };
          case ChipSweepBuild_Tags.InsufficientFee:
            logger.log(LOG_TAG, 'Chip sweep needs more L-BTC for the fee');
            return { kind: 'insufficientFee' };
        }
      } catch (error) {
        logger.error(LOG_TAG, 'Failed to build chip sweep:', error);
        throw wrapLwkError(error, 'chipSweep');
      } finally {
        keyCopy.fill(0);
      }
    });
  }

  /**
   * Build a signed transaction paying `amount` of `assetId` to `address` as an explicit
   * (unblinded) output. GDK refuses unconfidential addressees, so a test chip's `ex1...`
   * address can only be paid through LWK. Nothing is broadcast.
   *
   * `finish` is a synchronous JSI call (blinding runs on the JS thread), acceptable for the
   * dev-only caller.
   *
   * Refused in a release build: an unblinded output gives up the confidentiality of the payment.
   */
  async buildExplicitSendTx(params: ExplicitSendParams): Promise<ExplicitSendTx> {
    if (!__DEV__) {
      throw new LwkServiceError(
        LwkErrorType.CHIP_SWEEP_FAILED,
        'explicit send: available in development builds only',
      );
    }

    return this.enqueue(async () => {
      const network = this._network;
      const wollet = this._wollet;
      const signer = this._signer;
      if (!this._isLoggedIn || !network || !wollet || !signer) {
        throw new LwkServiceError(
          LwkErrorType.NOT_LOGGED_IN,
          'LWK not logged in. Call login first.',
        );
      }

      try {
        logger.log(LOG_TAG, `Building explicit send: ${params.amount} ${params.assetId}`);

        const builder = network.txBuilder();
        builder.addExplicitRecipient(
          new Address(params.address),
          BigInt(params.amount),
          params.assetId,
        );

        let pset: PsetInterface = builder.finish(wollet);
        pset = await signer.signAsync(pset);
        pset = await wollet.finalizeAsync(pset);

        const tx = pset.extractTx();
        return {
          txHex: tx.toString(),
          txid: tx.txid().toString(),
          fee: Number(tx.fee(getLbtcAssetId(this._networkType))),
        };
      } catch (error) {
        logger.error(LOG_TAG, 'Failed to build explicit send:', error);
        throw wrapLwkError(error);
      }
    });
  }

  /**
   * Get PSET details
   *
   * Analyzes a PSET and returns details about inputs/outputs.
   *
   * @param psetBase64 - Base64-encoded PSET
   * @returns PSET details
   */
  getPsetDetails(psetBase64: string): { balance: Map<AssetLiquidId, bigint> } | null {
    if (!this._wollet) {
      return null;
    }

    try {
      const pset = new Pset(psetBase64);
      const details = this._wollet.psetDetails(pset);
      return {
        balance: details.balance().balances() as Map<AssetLiquidId, bigint>,
      };
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to get PSET details:', error);
      return null;
    }
  }

  private notifyListeners(): void {
    this.observable.notify({ status: this.getStatus(), walletState: this.getWalletState() });
  }

  /**
   * Get current initialization status
   */
  getStatus(): LwkInitStatus {
    return {
      isInitialized: this._isInitialized,
      isLoggedIn: this._isLoggedIn,
      isSyncing: this._isSyncing,
      error: this._initError ?? undefined,
    };
  }

  /**
   * Get current wallet state
   */
  getWalletState(): LwkWalletState | null {
    if (!this._isLoggedIn) {
      return null;
    }

    return {
      network: this._networkType,
      descriptor: this._descriptorString || '',
      openedFromDescriptor: this._loggedInWithDescriptor,
      lastSyncTime: this._lastSyncTime,
      hasSyncedOnce: this.hasSyncedOnce(),
      balance: this._cachedBalance,
    };
  }

  /**
   * Check if LWK is ready for operations
   */
  isReady(): boolean {
    return this._isInitialized && this._isLoggedIn;
  }

  /** True once a sync completed since login — before that the wallet looks empty (Taxi must wait). */
  hasSyncedOnce(): boolean {
    return this._lastSyncTime !== null;
  }

  /**
   * Check if LWK is initialized
   */
  isInitialized(): boolean {
    return this._isInitialized;
  }

  /**
   * Check if LWK is logged in
   */
  isLoggedIn(): boolean {
    return this._isLoggedIn;
  }

  /**
   * Get the current network type
   */
  getNetworkType(): LwkNetworkType {
    return this._networkType;
  }

  /**
   * Get the descriptor string
   */
  getDescriptor(): string | null {
    return this._descriptorString;
  }

  /**
   * Reset the service (for testing)
   */
  async reset(): Promise<void> {
    await this.logout();
    this._network = null;
    this._isInitialized = false;
    this._baseDatabasePath = null;
    this._initError = null;
    this.observable.clearListeners();
  }
}

export const lwkService = new LwkService();
