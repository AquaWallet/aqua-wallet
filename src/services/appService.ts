/**
 * App Service
 *
 * IMPORTANT: This service is independent of React and serves as the central hub
 * for all application business logic throughout the app's lifecycle (startup,
 * normal operation, and shutdown).
 *
 * This is the orchestrator for all app-level services including:
 * - GDK (Green Development Kit) connection
 * - Authentication state management
 * - Configuration loading
 * - Wallet operations
 * - Network connectivity
 *
 * Architecture:
 * - Service Pattern: Pure TypeScript singleton, no React dependencies
 * - Orchestrator: Coordinates specialized services (GDK, Auth, Config, Wallet)
 * - Lifecycle Management: Handles initialization, runtime operations, and cleanup
 * - Observer Pattern: Notifies subscribers of state changes
 *
 * Usage:
 * - From React components: Use the `useApp()` hook
 * - From non-React code: Import `appService` singleton directly
 */

import RNFS from 'react-native-fs';
import gdkService from './gdk/GdkService';
import { GdkError } from './gdk/errors';
import { WalletAlreadyExistsError, WalletLimitReachedError } from './appService.errors';
import { GdkNetworkName } from './gdk/models/GdkConfig';
import type { GdkConfig, GdkLoginCredentials } from './gdk/models/GdkConfig';
import { lwkService, LwkNetworkType, LWK_DATABASE_DIR, LwkServiceError } from './lwk';
import { NetworkService } from './network/NetworkService';
import { secureStorage, SecureStorageKeys, type StoredWallet } from './storage';
import { mnemonicService } from './mnemonic/MnemonicService';
import { walletService } from './wallet/WalletService';
import { purgeWalletData } from './wallet/walletDataPurge';
import { connectivityService } from './connectivity/ConnectivityService';
import { databaseService } from './database';
import { appSettingsService, walletSettingsService, featureFlagsService } from './settings';
import { AppSettingKeys, WalletSettingKeys } from './settings/keys';
import {
  applyElectrumServerSettings as applyElectrumServerSettingsToGdk,
  verifyCustomElectrumGdkConnectivity,
  verifyCustomElectrumLwkConnectivity,
} from './settings/electrumServerSettings';
import {
  NetworkReconnectPhase,
  type ConnectWithMnemonicOptions,
  type ReconnectOptions,
} from './network/networkReconnect.types';
import { exchangeRateService } from './price/ExchangeRateService';
import { priceWidgetSyncService } from './widget/PriceWidgetSyncService';
import { feeEstimateService } from './fee';
import { swapService } from './swap';
import { pinAuthService } from './pin';
import { flutterMigrationService } from './migration';
import { accountService } from './account';
import { lnAddressRegistrationService } from './lightning-address/LnAddressRegistrationService';
import { pluginRegistry } from '../plugins/PluginRegistry';
import { createPluginContext } from '../plugins/PluginContextFactory';
import type { SamRockLinkRecord, StoredProfile } from './storage';
import { mergeSamRockLink } from './samrock/samRockLinkRecords';
import { Asset } from './wallet/types';
import { applyLanguage } from '../i18n';
import { logger } from '../utils/logger';
import { perfTracker } from '../utils/perfTracker';
import { ObservableManager } from '../utils/observable';
import type { IObservable, Observer } from '../utils/observable';

const LOG_TAG = 'AppService';
// Longer than ELECTRUM_VERIFY_TIMEOUT_MS's 60s — recovery also does a full rescan + LWK sync.
const GDK_CACHE_RECOVERY_TIMEOUT_MS = 90_000;
export const MAX_WALLETS = 21;

/**
 * Initialization Status
 * Tracks the one-time startup initialization process
 */
export interface InitializationStatus {
  isComplete: boolean;
  error?: Error;
  /**
   * Set when a cold-boot connect failed while a custom Electrum server was
   * active and we auto-reverted to the default server to recover. Holds an
   * i18n key for the UI to show as a one-time notice, then clear.
   */
  electrumFallbackNotice?: string;
  /**
   * True for the whole duration of an automatic GDK cache-corruption recovery
   * (disconnect, wipe, reconnect — can take tens of seconds). The UI must
   * show a blocking overlay while this is true: this recovery can start at
   * any moment during normal use (not just an explicit user action like
   * switching wallets), so without a visible block, touches queue up during
   * the silent recovery and fire against stale UI once it resolves.
   */
  isRecoveringGdkCache?: boolean;
  /**
   * True while the first-launch import of the Flutter app's secure storage runs. The UI shows
   * the same blocking overlay as for a GDK cache recovery; the splash keeps waiting because
   * walletCheckComplete is only set afterwards.
   */
  isMigratingFlutterData?: boolean;
  /**
   * Set once `checkForExistingWallet()` has run, so the UI can distinguish
   * "no wallet exists" from "wallet presence not yet determined". The splash
   * MUST NOT route to Welcome on the safety timeout until this is true —
   * otherwise a slow keychain read makes an existing wallet look absent and
   * strands a funded user on the Create/Restore screen.
   */
  walletCheckComplete?: boolean;
  /**
   * Startup steps that failed while init carried on without them. The wallet check still runs,
   * so a failure here never sends a funded user to Create/Restore.
   */
  degraded?: InitSubsystem[];
}

/** A startup step the app can run without, recorded in `InitializationStatus.degraded`. */
export type InitSubsystem = 'gdk' | 'database';

export { NetworkReconnectPhase } from './network/networkReconnect.types';
export type {
  ReconnectOptions,
  ConnectWithMnemonicOptions,
} from './network/networkReconnect.types';

export interface AppUpdate {
  initStatus: InitializationStatus;
  currentWallet: StoredWallet | null;
  wallets: StoredWallet[];
}

class AppService implements IObservable<AppUpdate> {
  private readonly observable = new ObservableManager<AppUpdate>(LOG_TAG);

  subscribe(observer: Observer<AppUpdate>): () => void {
    return this.observable.subscribe(observer);
  }

  // Initialization status (one-time startup)
  private initStatus: InitializationStatus = {
    isComplete: false,
    walletCheckComplete: false,
  };

  // Runtime wallet state (changes throughout app lifecycle)
  private currentWallet: StoredWallet | null = null;
  private wallets: StoredWallet[] = [];

  // Network services (created after GDK initialization)
  private liquidNetwork: NetworkService | null = null;
  private bitcoinNetwork: NetworkService | null = null;

  private initPromise: Promise<void> | null = null;
  private _isReconnecting = false;
  private _isRecoveringFromCacheCorruption = false;

  /**
   * Start initialization process
   * Can be called multiple times safely - will return the same promise
   */
  async initialize(): Promise<void> {
    // If already initializing, return the existing promise
    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = this.performInitialization();
    return this.initPromise;
  }

  private async performInitialization(): Promise<void> {
    try {
      logger.log(LOG_TAG, 'Starting app initialization...');

      await this.runDegradable('gdk', () => this.initializeGDK());
      this.initializeLWK();

      await this.runDegradable('database', () => databaseService.initialize());

      // Applies the persisted language to i18next before the first post-splash
      // screen renders.
      await this.loadAppSettings();

      await featureFlagsService.preload();
      void featureFlagsService.fetchRemoteSetup();

      // Runs after the database is up (the migration state lives there) and before anything reads
      // aqua-neo's keychain: the PIN service and the wallet check below each read their keys once.
      await flutterMigrationService.migrateIfNeeded({
        onProgress: migrating => this.setMigratingFlutterData(migrating),
      });

      // Must be ready before the splash screen navigates.
      await pinAuthService.initialize();

      await this.initializeNetworks();

      await this.determineWalletPresence();

      // Before the connect: the splash routes to Home after 7 s whether or not init is done, and
      // Home must not price in the default currency meanwhile.
      if (this.currentWallet) {
        try {
          // Loads wallet settings into memory so the rest of init can read them
          // synchronously.
          await walletSettingsService.setCurrentWallet(this.currentWallet.id);

          logger.log(LOG_TAG, 'Initializing exchange rate service...');
          this.startExchangeRates();
          logger.log(LOG_TAG, '✓ Exchange rate service initialized and polling started');
        } catch (error) {
          logger.error(LOG_TAG, 'Failed to initialize exchange rate service:', error);
          // Don't throw - non-critical, can initialize later
        }
      }

      if (this.currentWallet) {
        try {
          logger.log(LOG_TAG, 'Wallet found, connecting to networks...');

          // Get mnemonic for current wallet
          const mnemonic = await secureStorage.get(
            SecureStorageKeys.walletMnemonic(this.currentWallet.id),
          );

          if (mnemonic) {
            if (await this.connectWithMnemonicOrRecover(mnemonic)) {
              logger.log(LOG_TAG, '✓ Connected to networks with existing wallet');
            }
          } else {
            logger.error(LOG_TAG, '✗ Mnemonic not found for wallet');
          }
        } catch (error) {
          logger.error(LOG_TAG, 'Failed to connect with existing wallet:', error);
          // Don't throw - allow app to continue, user can restore wallet
        }
      } else {
        logger.log(LOG_TAG, 'No wallet found, skipping network connection');
      }

      priceWidgetSyncService.start();

      if (this.currentWallet) {
        this.startWalletServices(this.currentWallet.id);
        await this.startAccountService(this.currentWallet.id);
      }

      try {
        logger.log(LOG_TAG, 'Initializing plugins...');
        pluginRegistry.configure(() => createPluginContext());
        await pluginRegistry.initializeAll();
        logger.log(LOG_TAG, '✓ Plugins initialized');
      } catch (error) {
        logger.error(LOG_TAG, 'Failed to initialize plugins:', error);
        // Don't throw - non-critical
      }

      // Fee estimates come from public APIs (Mempool.space), so no wallet is needed.
      try {
        logger.log(LOG_TAG, 'Starting fee estimate polling...');
        feeEstimateService.startPolling();
        logger.log(LOG_TAG, '✓ Fee estimate polling started');
      } catch (error) {
        logger.error(LOG_TAG, 'Failed to start fee estimate polling:', error);
        // Don't throw - non-critical, can start later
      }

      this.setupConnectivityMonitoring();

      this.initStatus.isComplete = true;
      logger.log(LOG_TAG, 'Initialization complete');
      logger.log(LOG_TAG, '  Current wallet:', this.currentWallet?.name || 'none');
      logger.log(LOG_TAG, '  Total wallets:', this.wallets.length);

      this.notifyListeners();
    } catch (error) {
      logger.error(LOG_TAG, 'Initialization failed:', error);
      // The splash routes on this error, so wallet presence and the passcode state must be loaded
      // first. Neither call throws.
      if (!this.initStatus.walletCheckComplete) {
        await pinAuthService.initialize();
        await this.determineWalletPresence();
      }
      this.initStatus.error = error as Error;
      this.notifyListeners();
      throw error;
    }
  }

  /** Runs a startup step whose failure must not stop the wallet check, recording it as degraded. */
  private async runDegradable(subsystem: InitSubsystem, step: () => Promise<void>): Promise<void> {
    try {
      await step();
    } catch (error) {
      logger.error(LOG_TAG, `Startup continues without ${subsystem}:`, error);
      this.initStatus.degraded = [...(this.initStatus.degraded ?? []), subsystem];
    }
  }

  /** The splash may route once this has run, even if the rest of init hasn't finished. */
  private async determineWalletPresence(): Promise<void> {
    await this.checkForExistingWallet();
    this.initStatus.walletCheckComplete = true;
    this.notifyListeners();
  }

  /**
   * Initialize GDK (Green Development Kit) library
   */
  private async initializeGDK(): Promise<void> {
    logger.log(LOG_TAG, 'Initializing GDK library...');

    const appFilesDir = RNFS.DocumentDirectoryPath;
    const gdkDataDir = `${appFilesDir}/gdk`;

    logger.log(LOG_TAG, `Using data directory: ${gdkDataDir}`);

    const config: GdkConfig = {
      datadir: gdkDataDir,
      log_level: 'info',
    };

    await gdkService.initialize(config);
    logger.log(LOG_TAG, '✓ GDK library initialized');
  }

  /**
   * Initialize LWK (Liquid Wallet Kit) library
   *
   * LWK is used for advanced Liquid operations (Payjoin, signing).
   * The wallet can function normally with GDK alone.
   */
  private initializeLWK(): void {
    logger.log(LOG_TAG, 'Initializing LWK...');

    // Use RNFS for app directory
    const appFilesDir = RNFS.DocumentDirectoryPath;

    // Initialize LWK service with database path
    lwkService.initialize(LwkNetworkType.MAINNET, appFilesDir);

    logger.log(LOG_TAG, '✓ LWK initialized');
  }

  private getLwkDatabasePath(walletId?: string): string {
    const basePath = `${RNFS.DocumentDirectoryPath}/${LWK_DATABASE_DIR}`;
    return walletId ? `${basePath}/${walletId}` : basePath;
  }

  private async deleteLwkDatabase(walletId?: string): Promise<void> {
    try {
      const path = this.getLwkDatabasePath(walletId);
      if (await RNFS.exists(path)) {
        await RNFS.unlink(path);
        logger.log(LOG_TAG, `✓ LWK database deleted${walletId ? ` for wallet ${walletId}` : ''}`);
      }
    } catch (fsError) {
      logger.error(LOG_TAG, 'Failed to delete LWK database:', fsError);
    }
  }

  /**
   * Initialize network services (Liquid and Bitcoin)
   */
  private async initializeNetworks(): Promise<void> {
    logger.log(LOG_TAG, 'Initializing network services...');

    // Create network service instances
    this.liquidNetwork = new NetworkService(gdkService, GdkNetworkName.LIQUID_MAINNET);
    this.bitcoinNetwork = new NetworkService(gdkService, GdkNetworkName.BITCOIN_MAINNET);

    // These instances persist for the app's lifetime (only their sessions get
    // swapped out on reconnect), so subscribe once here rather than per-connect.
    this.liquidNetwork.on(
      'cacheCorruption',
      () => void this.handleNetworkCacheCorruption('liquid'),
    );
    this.bitcoinNetwork.on(
      'cacheCorruption',
      () => void this.handleNetworkCacheCorruption('bitcoin'),
    );

    logger.log(LOG_TAG, '✓ Network services initialized');
  }

  /**
   * Only a regained connection is forwarded to GDK, to cut its reconnect backoff short. A lost one
   * is not: the OS verdict behind it (Android's "validated" check, for one) can read offline while
   * the Electrum servers are reachable, and GDK notices a real outage on its own.
   */
  private setupConnectivityMonitoring(): void {
    logger.log(LOG_TAG, 'Setting up connectivity monitoring...');

    connectivityService.start();

    connectivityService.on('connectivityChanged', async (isConnected: boolean) => {
      logger.log(
        LOG_TAG,
        `Device connectivity changed: ${isConnected ? 'connected' : 'disconnected'}`,
      );

      if (!isConnected) {
        return;
      }

      if (!this.liquidNetwork || !this.bitcoinNetwork) {
        logger.warn(LOG_TAG, 'Networks not initialized, skipping reconnect hint');
        return;
      }

      await Promise.all(
        [this.liquidNetwork, this.bitcoinNetwork]
          .filter(network => network.hasSession())
          .map(network => network.reconnectHint('connect')),
      );
    });

    logger.log(LOG_TAG, '✓ Connectivity monitoring setup complete');
  }

  /**
   * Connect and login to both networks with mnemonic
   *
   * Connects to Liquid and Bitcoin networks in parallel for faster initialization.
   *
   * @param mnemonic - 12 or 24 word mnemonic phrase (space-separated)
   */
  async connectWithMnemonic(mnemonic: string, options?: ConnectWithMnemonicOptions): Promise<void> {
    if (!this.liquidNetwork || !this.bitcoinNetwork) {
      throw new Error('Network services not initialized');
    }

    await this.applyElectrumServerSettings();

    logger.log(LOG_TAG, 'Connecting to networks with mnemonic (parallel)...');

    const credentials: GdkLoginCredentials = {
      mnemonic,
    };

    options?.onPhase?.(NetworkReconnectPhase.connectingNetworks);

    // Connect to both networks in parallel
    await Promise.all([
      // Liquid network connection
      (async () => {
        logger.log(LOG_TAG, 'Connecting to Liquid...');
        await this.liquidNetwork!.createSession();
        const liquidConnected = await this.liquidNetwork!.connect();
        if (!liquidConnected) {
          throw new Error('Liquid network connection failed');
        }
        const walletId = await this.liquidNetwork!.loginUser(credentials);

        if (!walletId) {
          throw new Error('Liquid authentication failed');
        }

        logger.log(LOG_TAG, '✓ Liquid connected');
      })(),

      // Bitcoin network connection + subaccount check
      (async () => {
        logger.log(LOG_TAG, 'Connecting to Bitcoin...');
        await this.bitcoinNetwork!.createSession();
        const bitcoinConnected = await this.bitcoinNetwork!.connect();
        if (!bitcoinConnected) {
          throw new Error('Bitcoin network connection failed');
        }
        const walletId = await this.bitcoinNetwork!.loginUser(credentials);

        if (!walletId) {
          throw new Error('Bitcoin authentication failed');
        }

        // Create Bitcoin subaccount if it doesn't exist
        logger.log(LOG_TAG, 'Checking Bitcoin subaccount...');
        const subaccount = await this.bitcoinNetwork!.getSubaccount(1);
        if (!subaccount) {
          logger.log(LOG_TAG, 'Creating Bitcoin SegWit subaccount...');
          await this.bitcoinNetwork!.createSegwitSubaccount();
        }

        logger.log(LOG_TAG, '✓ Bitcoin connected');
      })(),
    ]);

    logger.log(LOG_TAG, '✓ Successfully connected to both networks');

    const settings = await appSettingsService.getSettings();
    const gdkVerifyActive =
      settings.customElectrumServerEnabled &&
      !!(settings.customElectrumServerBtcUrl || settings.customElectrumServerLiquidUrl);
    // Custom Liquid Electrum keeps blocking semantics: the first full scan is
    // awaited un-capped; the 60s verify timeout only bounds a quick re-sync.
    const lwkSyncBlocking =
      settings.customElectrumServerEnabled && !!settings.customElectrumServerLiquidUrl;

    if (this.liquidNetwork && this.bitcoinNetwork) {
      if (gdkVerifyActive) {
        options?.onPhase?.(NetworkReconnectPhase.verifyingElectrum);
      }
      await verifyCustomElectrumGdkConnectivity(settings, {
        verifyBitcoinElectrum: () => this.bitcoinNetwork!.verifyElectrumRefresh(),
        verifyLiquidElectrum: () => this.liquidNetwork!.verifyElectrumRefresh(),
      });
    }

    if (lwkSyncBlocking) {
      options?.onPhase?.(NetworkReconnectPhase.syncingWallet);
    }
    await this.loginLwkWithGdkDescriptor(mnemonic, lwkSyncBlocking);

    if (this.liquidNetwork && this.bitcoinNetwork) {
      await verifyCustomElectrumLwkConnectivity(settings, () => lwkService.syncWallet());
    }
  }

  /**
   * Login to LWK using the CT descriptor from GDK
   *
   * Gets the Confidential Transactions descriptor from GDK's Liquid session
   * and uses it to initialize LWK for advanced Liquid operations.
   *
   * @param mnemonic - The wallet mnemonic (same as used for GDK)
   * @param awaitInitialSync - Block until the first sync completes (custom
   *   Liquid Electrum) instead of running it in the background
   */
  private async loginLwkWithGdkDescriptor(
    mnemonic: string,
    awaitInitialSync: boolean,
  ): Promise<void> {
    if (!this.liquidNetwork) {
      logger.error(LOG_TAG, 'Liquid network not initialized, skipping LWK login');
      return;
    }

    const sessionId = this.liquidNetwork.getSessionId();
    if (!sessionId) {
      logger.error(LOG_TAG, 'Liquid session not available, skipping LWK login');
      return;
    }

    // Get the CT (Confidential Transactions) descriptor from GDK rather than deriving it in LWK.
    // While derivation is deterministic, GDK supports multiple subaccount types (p2wpkh, p2sh_p2wpkh, etc.)
    // each with different derivation paths. LWK's wpkhSlip77Descriptor() assumes native segwit (p2wpkh),
    // but GDK might be configured differently (e.g., legacy wallets using nested segwit).
    // Using GDK's descriptor ensures LWK operates on the exact same wallet/addresses.

    // Get descriptors from subaccount
    // GDK returns two descriptors: [0] for external (receive), [1] for internal (change)
    const subaccountsResult = await gdkService.getSubaccounts(sessionId, false);
    const subaccount0 = subaccountsResult?.subaccounts?.[0];
    const externalDescriptor = subaccount0?.core_descriptors?.[0];

    const walletId = this.currentWallet!.id;
    const walletDbPath = this.getLwkDatabasePath(walletId);

    await RNFS.mkdir(walletDbPath);

    if (!externalDescriptor) {
      logger.warn(LOG_TAG, 'No CT descriptor available from GDK, using mnemonic-based login');
      // Fallback to mnemonic-based login (derives SLIP77 descriptor)
      await lwkService.loginWithMnemonic(mnemonic, walletId);
    } else {
      // Combine external (/0/*) and internal (/1/*) descriptors into single descriptor with <0;1>/* syntax
      // This allows LWK to see both receive and change addresses
      // Remove checksum (#xxxxx) as it will be invalid after modification
      let combinedDescriptor = externalDescriptor.replace(/#[a-z0-9]+$/, ''); // Remove checksum
      combinedDescriptor = combinedDescriptor.replace('/0/*)', '/<0;1>/*)'); // Combine paths

      await lwkService.loginWithDescriptor(mnemonic, combinedDescriptor, walletId);
    }

    // Login has settled (awaited above); this throws if it latched an error
    lwkService.checkLoginStatus();

    perfTracker.mark('lwk-initial-sync');

    if (awaitInitialSync) {
      await lwkService.syncWallet();
      perfTracker.measure('lwk-initial-sync', 'blockingSyncComplete');
      logger.log(LOG_TAG, '✓ LWK logged in and synced');
      return;
    }

    // Initial sync runs in the background — LWK data is only consumed by Taxi, which is
    // gated on the first completed sync.
    lwkService
      .syncWallet()
      .then(() => {
        perfTracker.measure('lwk-initial-sync', 'backgroundSyncComplete');
        logger.log(LOG_TAG, '✓ Background LWK sync complete');
      })
      .catch(error => {
        logger.error(LOG_TAG, 'Background LWK sync failed:', error);
      });

    logger.log(LOG_TAG, '✓ LWK logged in, sync started in background');
  }

  /**
   * Generate a new 12-word mnemonic
   */
  async generateMnemonic(): Promise<string> {
    return gdkService.generateMnemonic12();
  }

  /**
   * Validate a mnemonic phrase
   */
  async validateMnemonic(mnemonic: string): Promise<boolean> {
    return gdkService.validateMnemonic(mnemonic);
  }

  /**
   * Load global app settings (language, auto-lock) into the AppSettingsService cache
   * and apply the persisted language to i18next.
   *
   * Runs right after the database is ready and before the first post-splash screen
   * renders — so there's no flash of the default language and auto-lock is armed with
   * the correct duration from app start. Global (not wallet-scoped): runs even with no wallet.
   */
  private async loadAppSettings(): Promise<void> {
    try {
      const settings = await appSettingsService.getSettings();
      await applyLanguage(settings.languageCode);
      logger.log(
        LOG_TAG,
        `App settings loaded: language=${settings.languageCode}, autoLock=${settings.autoLockDuration}s`,
      );
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to load app settings:', error);
      // Non-fatal — hooks fall back to lazy load / defaults.
    }
  }

  /**
   * Get current initialization status
   */
  getInitStatus(): InitializationStatus {
    return { ...this.initStatus };
  }

  /**
   * Get current wallet
   */
  getCurrentWallet(): StoredWallet | null {
    return this.currentWallet;
  }

  /**
   * Get all wallets
   */
  getWallets(): StoredWallet[] {
    return [...this.wallets];
  }

  isWalletLimitReached(): boolean {
    return this.wallets.length >= MAX_WALLETS;
  }

  /**
   * Get current block height for an asset
   * Returns the current block height from the appropriate network (Bitcoin or Liquid)
   *
   * @param asset - The asset to get block height for
   * @returns Current block height (0 if network not initialized)
   */
  getCurrentBlockHeight(asset: Asset): number {
    // Determine which network to use based on asset type
    const network = asset.isLiquidNetwork() ? this.liquidNetwork : this.bitcoinNetwork;

    return network?.getCurrentBlockHeight() || 0;
  }

  private notifyListeners(): void {
    const currentWallet = this.getCurrentWallet();
    this.observable.notify({
      initStatus: this.getInitStatus(),
      currentWallet,
      wallets: this.getWallets(),
    });
    void pluginRegistry.notifyWalletChange(currentWallet?.id ?? null).catch(error => {
      logger.error(LOG_TAG, 'Plugin wallet change notification failed:', error);
    });
  }

  /**
   * Clear all stored wallets and their mnemonics from secure storage
   *
   * WARNING: This will permanently delete all wallet data!
   * Use only for development/testing purposes.
   */
  private async clearAllStoredWallets(): Promise<void> {
    logger.log(LOG_TAG, 'Clearing all stored wallets...');

    try {
      // 1. Load existing wallets list to get wallet IDs
      const walletsJson = await secureStorage.get(SecureStorageKeys.storedWalletsList);

      let walletIds: string[] = [];
      if (walletsJson) {
        try {
          const wallets: StoredWallet[] = JSON.parse(walletsJson);
          walletIds = wallets.map(w => w.id);
          logger.log(LOG_TAG, `Found ${walletIds.length} wallet(s) to delete`);
        } catch (parseError) {
          logger.error(LOG_TAG, 'Failed to parse stored wallets list:', parseError);
        }
      }

      // 2. Delete all secure storage data including wallet mnemonics
      await secureStorage.deleteAll(walletIds);

      // 3. Delete entire LWK database directory
      await this.deleteLwkDatabase();

      logger.log(LOG_TAG, '✓ All stored wallets and mnemonics cleared');
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to clear stored wallets:', error);
      // Don't throw - allow initialization to continue
    }
  }

  /**
   * Check for existing wallet in secure storage
   */
  private async checkForExistingWallet(): Promise<void> {
    logger.log(LOG_TAG, 'Checking for existing wallet...');

    try {
      // 1. Load the stored wallets list and current wallet ID together.
      // They're independent keychain entries, and value-returning Keystore
      // reads can each take several seconds on some devices — reading them in
      // parallel (instead of serially) keeps wallet determination ahead of the
      // splash safety timeout.
      const values = await secureStorage.getMultiple([
        SecureStorageKeys.storedWalletsList,
        SecureStorageKeys.currentWalletId,
      ]);
      const walletsJson = values[SecureStorageKeys.storedWalletsList];
      const currentWalletId = values[SecureStorageKeys.currentWalletId];

      if (!walletsJson) {
        logger.log(LOG_TAG, 'No stored wallets found');
        this.currentWallet = null;
        this.wallets = [];
        return;
      }

      // 2. Parse wallet metadata
      let wallets: StoredWallet[] = [];
      try {
        const parsed = JSON.parse(walletsJson);
        if (Array.isArray(parsed)) {
          wallets = parsed;
        }
      } catch (parseError) {
        logger.error(LOG_TAG, 'Failed to parse stored wallets:', parseError);
        this.currentWallet = null;
        this.wallets = [];
        return;
      }

      this.wallets = wallets;
      logger.log(LOG_TAG, `Found ${wallets.length} stored wallet(s)`);

      // 3. Resolve the current wallet ID (read in parallel above)
      if (!currentWalletId) {
        logger.log(LOG_TAG, 'No current wallet ID set');
        this.currentWallet = await this.firstSeededWallet(wallets);
        return;
      }

      logger.log(LOG_TAG, `Current wallet ID: ${currentWalletId}`);

      // 4. Find current wallet in list
      const currentWallet = wallets.find(w => w.id === currentWalletId);

      if (!currentWallet) {
        logger.log(LOG_TAG, 'Current wallet not found in list');
        this.currentWallet = await this.firstSeededWallet(wallets);
        return;
      }

      // 5. Validate mnemonic exists for current wallet
      const hasMnemonic = await secureStorage.has(
        SecureStorageKeys.walletMnemonic(currentWalletId),
      );

      if (!hasMnemonic) {
        logger.error(LOG_TAG, 'Wallet metadata exists but mnemonic is missing!');
        this.currentWallet = await this.firstSeededWallet(wallets.filter(w => w !== currentWallet));
        return;
      }

      // 6. Wallet is valid
      this.currentWallet = currentWallet;
      logger.log(LOG_TAG, `✓ Found valid wallet: "${currentWallet.name}"`);
    } catch (error) {
      logger.error(LOG_TAG, 'Error checking for wallet:', error);
      this.currentWallet = null;
      this.wallets = [];
    }
  }

  private async firstSeededWallet(candidates: StoredWallet[]): Promise<StoredWallet | null> {
    for (const wallet of candidates) {
      if (await secureStorage.has(SecureStorageKeys.walletMnemonic(wallet.id))) {
        logger.warn(LOG_TAG, `Falling back to wallet ${wallet.id} ("${wallet.name}")`);
        return wallet;
      }
    }
    return null;
  }

  /**
   * Switch to a different wallet
   *
   * This method handles switching between multiple stored wallets by:
   * 1. Disconnecting from current network sessions
   * 2. Loading the new wallet's mnemonic
   * 3. Reconnecting to networks with the new wallet
   * 4. Updating app state
   *
   * @param walletId - BIP32 fingerprint of the wallet to switch to
   * @throws Error if the wallet or its mnemonic is missing. A failed connect does not throw.
   *
   * @example
   * await appService.switchWallet('a1b2c3d4');
   */
  async switchWallet(walletId: string, options?: ConnectWithMnemonicOptions): Promise<void> {
    logger.log(LOG_TAG, `Switching to wallet: ${walletId}`);
    perfTracker.mark('wallet-switch');

    // A timed-out cache recovery keeps connecting in the background — its late
    // phase emissions must not resurrect the caller's processing UI.
    let phaseActive = true;
    const guarded: ConnectWithMnemonicOptions = {
      onPhase: phase => {
        if (phaseActive) {
          logger.log(LOG_TAG, `Switch phase: ${phase}`);
          perfTracker.measure('wallet-switch', phase);
          options?.onPhase?.(phase);
        } else {
          logger.warn(LOG_TAG, `Ignoring late phase emission after switch settled: ${phase}`);
        }
      },
    };

    try {
      // 1. Validate wallet exists in wallets list
      const wallet = this.wallets.find(w => w.id === walletId);
      if (!wallet) {
        throw new Error(`Wallet with ID ${walletId} not found`);
      }

      // 2. Get mnemonic from secure storage
      const mnemonic = await secureStorage.get(SecureStorageKeys.walletMnemonic(walletId));

      if (!mnemonic) {
        throw new Error(`Mnemonic not found for wallet ID: ${walletId}`);
      }

      // 3. Disconnect from current network sessions (full cleanup)
      logger.log(LOG_TAG, 'Disconnecting from current sessions...');
      this.emitDisconnectingPhase(guarded.onPhase);
      walletService.detachListeners();
      await this.disconnectNetworks();

      // 4. Update current wallet ID in secure storage
      logger.log(LOG_TAG, 'Updating current wallet ID...');
      await secureStorage.save(SecureStorageKeys.currentWalletId, walletId);

      // 5. Update app state
      this.currentWallet = wallet;

      // 6. Connect to networks with new wallet's mnemonic
      logger.log(LOG_TAG, 'Connecting to networks with new wallet...');
      await this.connectWithMnemonicOrRecover(mnemonic, guarded);

      guarded.onPhase?.(NetworkReconnectPhase.finalizing);

      // 7. Load wallet settings for sync access + reinitialize exchange rate service
      try {
        // Load new wallet's settings into memory for sync access
        await walletSettingsService.setCurrentWallet(walletId);

        this.startExchangeRates();
        logger.log(LOG_TAG, '✓ Exchange rate service reinitialized');
      } catch (error) {
        logger.error(LOG_TAG, 'Failed to reinitialize exchange rate service:', error);
        // Don't throw - non-critical
      }

      // 8. Bring up the new wallet's services
      this.startWalletServices(walletId);
      await this.startAccountService(walletId);

      // 9. Notify listeners
      this.notifyListeners();

      perfTracker.measure('wallet-switch', 'complete');
      logger.log(LOG_TAG, `✓ Successfully switched to wallet: "${wallet.name}"`);
    } catch (error) {
      perfTracker.measure('wallet-switch', 'failed');
      logger.error(LOG_TAG, 'Failed to switch wallet:', error);
      throw error;
    } finally {
      phaseActive = false;
    }
  }

  /**
   * LWK logout drains behind any in-flight scan (FIFO, not cancellable) — label
   * that wait 'Syncing wallet…' instead of a seemingly-hung 'Disconnecting…'.
   */
  private emitDisconnectingPhase(onPhase?: (phase: NetworkReconnectPhase) => void): void {
    onPhase?.(
      lwkService.getStatus().isSyncing
        ? NetworkReconnectPhase.syncingWallet
        : NetworkReconnectPhase.disconnecting,
    );
  }

  /**
   * GDK's Electrum sync deletes locally-cached transactions it can no longer
   * verify against whatever server it's currently synced with, which can leave
   * an on-disk cache corrupted enough that fee calculation fails outright —
   * surfacing as this specific GdkError, persisting across app restarts and
   * even after settings are reverted to the default server (the corruption is
   * in the cache files, not the settings). See GA_remove_account usage below.
   */
  private isRecoverableGdkCacheCorruption(error: unknown): boolean {
    return error instanceof GdkError && error.code.includes('unexpected tx balance');
  }

  /**
   * Wipe the given network(s)' GDK cache and reconnect. Shared by both:
   * - connectWithMnemonicOrRecover, when the corruption surfaces at connect time
   *   (doesn't know which network is at fault — wipes both defensively)
   * - the 'cacheCorruption' event handlers below, which know exactly which
   *   network reported it (wired once per NetworkService in initializeNetworks)
   * If a custom Electrum server is currently active, also reverts to the
   * default server (it may be the actual cause), leaving
   * initStatus.electrumFallbackNotice set so the UI can show a one-time notice.
   */
  private async recoverFromGdkCacheCorruption(
    mnemonic: string,
    networks: { bitcoin?: boolean; liquid?: boolean },
    options?: ConnectWithMnemonicOptions,
    // The connect-time callers bring the swap service up themselves; the background event path has
    // nothing after this, and its disconnect shut the service down.
    bringUpSwap = false,
  ): Promise<boolean> {
    // Killswitch — off by default until this unattended, UI-blocking recovery is proven safe.
    if (!(await featureFlagsService.getFlag('gdkCacheAutoRecoveryEnabled', false))) {
      logger.warn(LOG_TAG, 'GDK cache auto-recovery is disabled — not attempting wipe/retry');
      return false;
    }

    // This can take tens of seconds and, via the 'cacheCorruption' event path,
    // can start at any moment during normal use — the UI must show a blocking
    // overlay for the whole duration so touches don't queue up and fire once
    // this resolves (see App.tsx's RippleProcessing overlay).
    this.initStatus = { ...this.initStatus, isRecoveringGdkCache: true };
    this.notifyListeners();

    try {
      const settings = await appSettingsService.getSettings();
      const hadCustomServer = settings.customElectrumServerEnabled;

      if (hadCustomServer) {
        await appSettingsService.clearCustomElectrumUrls();
        await appSettingsService.setValue(AppSettingKeys.customElectrumServerEnabled, 'false');
      }

      // Hard bound so a hung reconnect can't lock the user behind the overlay forever.
      await Promise.race([
        (async () => {
          const walletId = this.currentWallet?.id;
          await this.disconnectNetworks({ wipeGdkCache: networks });
          await this.connectWithMnemonic(mnemonic, options);
          // Done where the connect completes, not where the race returns: a connect that outlives
          // the timeout still brings the service back, but never for a wallet switched meanwhile.
          if (
            bringUpSwap &&
            this.currentWallet?.id === walletId &&
            this.liquidNetwork &&
            this.bitcoinNetwork
          ) {
            swapService.initialize(this.liquidNetwork, this.bitcoinNetwork);
          }
        })(),
        new Promise<never>((_, reject) =>
          setTimeout(
            () => reject(new Error('GDK cache recovery timed out')),
            GDK_CACHE_RECOVERY_TIMEOUT_MS,
          ),
        ),
      ]);

      if (hadCustomServer) {
        this.initStatus = {
          ...this.initStatus,
          electrumFallbackNotice: 'electrumServerAutoRevertedNotice',
        };
      }
      logger.log(LOG_TAG, '✓ Recovered after wiping GDK cache and retrying');
      return true;
    } catch (fallbackError) {
      logger.error(LOG_TAG, 'Retry after cache wipe also failed:', fallbackError);
      return false;
    } finally {
      this.initStatus = { ...this.initStatus, isRecoveringGdkCache: false };
      this.notifyListeners();
    }
  }

  /**
   * Handles a NetworkService 'cacheCorruption' event — fired whenever any GDK
   * call on that network (not just the initial connect) hits the known
   * corruption signature, e.g. a background transaction refresh. Guarded so
   * repeated events (the same broken fetch retries on every block/poll) don't
   * trigger overlapping recovery attempts.
   */
  private async handleNetworkCacheCorruption(network: 'bitcoin' | 'liquid'): Promise<void> {
    if (this._isRecoveringFromCacheCorruption || !this.currentWallet) {
      return;
    }
    this._isRecoveringFromCacheCorruption = true;
    try {
      const mnemonic = await secureStorage.get(
        SecureStorageKeys.walletMnemonic(this.currentWallet.id),
      );
      if (!mnemonic) {
        return;
      }
      logger.warn(
        LOG_TAG,
        `Detected corrupted GDK cache on ${network} during background sync — wiping and retrying`,
      );
      await this.recoverFromGdkCacheCorruption(mnemonic, { [network]: true }, undefined, true);
    } finally {
      this._isRecoveringFromCacheCorruption = false;
    }
  }

  /**
   * Connect with mnemonic, automatically wiping GDK's cache and retrying once
   * if the connect fails with the known cache-corruption signature. A connect
   * that still fails is logged, not thrown: a cold start and a wallet switch
   * both go on to bring the wallet's services up. Resolves to whether the
   * networks are connected.
   */
  private async connectWithMnemonicOrRecover(
    mnemonic: string,
    options?: ConnectWithMnemonicOptions,
  ): Promise<boolean> {
    try {
      await this.connectWithMnemonic(mnemonic, options);
      return true;
    } catch (error) {
      const recovered = this.isRecoverableGdkCacheCorruption(error)
        ? await this.recoverFromGdkCacheCorruption(
            mnemonic,
            { bitcoin: true, liquid: true },
            options,
          )
        : false;
      if (!recovered) {
        logger.error(
          LOG_TAG,
          'Failed to connect to networks:',
          // LwkService already logged the text, where it cannot hold the phrase.
          error instanceof LwkServiceError ? error.type : error,
        );
      }
      return recovered;
    }
  }

  private startWalletServices(walletId: string): void {
    if (!this.liquidNetwork || !this.bitcoinNetwork) {
      return;
    }

    try {
      logger.log(LOG_TAG, 'Initializing wallet service...');
      walletService.initialize(this.liquidNetwork, this.bitcoinNetwork, walletId);
      logger.log(LOG_TAG, '✓ Wallet service initialized');
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to initialize wallet service:', error);
    }

    try {
      logger.log(LOG_TAG, 'Initializing swap service...');
      swapService.initialize(this.liquidNetwork, this.bitcoinNetwork);
      logger.log(LOG_TAG, '✓ Swap service initialized');
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to initialize swap service:', error);
    }
  }

  private async startAccountService(walletId: string): Promise<void> {
    try {
      logger.log(LOG_TAG, 'Initializing account service...');
      accountService.setLnAddressRegistration(lnAddressRegistrationService);
      await accountService.initialize(walletId);
      logger.log(LOG_TAG, '✓ Account service initialized');
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to initialize account service:', error);
    }
  }

  private startExchangeRates(): void {
    const settings = walletSettingsService.getCurrentSettings();
    exchangeRateService.applyPreferences({
      currency: settings.referenceCurrency,
      source: settings.priceSource,
    });
    exchangeRateService.startPolling();
  }

  /** Clear the one-time Electrum fallback notice once the UI has shown it. */
  clearElectrumFallbackNotice(): void {
    if (this.initStatus.electrumFallbackNotice) {
      this.initStatus = { ...this.initStatus, electrumFallbackNotice: undefined };
      this.notifyListeners();
    }
  }

  /**
   * Try Again on the Welcome sheet. Reloads the wallet list and then the PIN, in the order a cold
   * start reads them, so the caller's route passes the same passcode gate as the splash does.
   * Returns the wallet to open, or null when none came over.
   */
  async retryFlutterMigration(): Promise<string | null> {
    await flutterMigrationService.retrySecure({
      onProgress: migrating => this.setMigratingFlutterData(migrating),
      dropOrphanPin: async () => {
        await pinAuthService.removePin();
        // removePin() leaves auto-lock at "immediately". Without a row the default applies, and
        // the settings import can still bring Flutter's own duration; a row written here would be
        // kept over it.
        try {
          await appSettingsService.clearValue(AppSettingKeys.autoLockDuration);
        } catch (error) {
          logger.error(LOG_TAG, 'Failed to clear auto-lock duration', error);
        }
      },
    });
    await this.checkForExistingWallet();
    await pinAuthService.reload();
    this.notifyListeners();
    return this.currentWallet?.id ?? this.wallets[0]?.id ?? null;
  }

  private setMigratingFlutterData(migrating: boolean): void {
    this.initStatus.isMigratingFlutterData = migrating;
    this.notifyListeners();
  }

  /**
   * Register custom Electrum URLs with GDK and set the LWK override.
   * Called from connectWithMnemonic so every connect path picks them up —
   * on startup, wallet switch, and manual reconnect alike.
   */
  private async applyElectrumServerSettings(): Promise<void> {
    const settings = await appSettingsService.getSettings();
    await applyElectrumServerSettingsToGdk(settings, gdkService, lwkService);
  }

  /**
   * Reconnect both networks, applying current Electrum server settings.
   * Called after the user saves custom Electrum settings or resets to defaults.
   */
  async reconnectNetworks(options?: ReconnectOptions): Promise<void> {
    if (this._isReconnecting) {
      return;
    }
    if (!this.currentWallet) {
      throw new Error('No active wallet');
    }
    this._isReconnecting = true;
    try {
      const mnemonic = await secureStorage.get(
        SecureStorageKeys.walletMnemonic(this.currentWallet.id),
      );
      if (!mnemonic) {
        throw new Error('Mnemonic not found');
      }

      this.emitDisconnectingPhase(options?.onPhase);
      walletService.detachListeners();
      await this.disconnectNetworks({ wipeGdkCache: options?.wipeGdkCache });
      try {
        await this.connectWithMnemonic(mnemonic, { onPhase: options?.onPhase });
        options?.onPhase?.(NetworkReconnectPhase.finalizing);
      } finally {
        this.startWalletServices(this.currentWallet.id);
      }
      await this.startAccountService(this.currentWallet.id);

      this.notifyListeners();
    } finally {
      this._isReconnecting = false;
    }
  }

  /**
   * Disconnect from all network sessions
   *
   * This performs a clean disconnection from both Liquid and Bitcoin networks
   * by destroying their sessions.
   */
  private async disconnectNetworks(options?: {
    wipeGdkCache?: { bitcoin?: boolean; liquid?: boolean };
  }): Promise<void> {
    logger.log(LOG_TAG, 'Performing full network cleanup...');

    try {
      // Exchange rates are left running: they depend on neither the networks nor the wallet.

      // Shutdown swap service
      try {
        logger.log(LOG_TAG, 'Shutting down swap service...');
        swapService.shutdown();
        logger.log(LOG_TAG, '✓ Swap service shut down');
      } catch (error) {
        logger.error(LOG_TAG, 'Error shutting down swap service:', error);
        // Don't throw - continue with network cleanup
      }

      try {
        // Awaited: logout drains the LWK operation queue before destroying native handles,
        // so the sled DB wipe below never races an in-flight scan.
        await lwkService.logout();
      } catch (error) {
        logger.error(LOG_TAG, 'Error logging out of LWK:', error);
      }

      // Wipe LWK sled DB after logout — ensures lock files and WAL are cleaned up
      // even if sled's flock release is delayed by background thread teardown.
      const currentWalletId = this.currentWallet?.id;
      if (currentWalletId) {
        try {
          const lwkDbPath = this.getLwkDatabasePath(currentWalletId);
          if (await RNFS.exists(lwkDbPath)) {
            logger.debug(LOG_TAG, `Wiping LWK DB: ${lwkDbPath}`);
            await RNFS.unlink(lwkDbPath);
          }
        } catch (error) {
          logger.error(LOG_TAG, 'Error wiping LWK DB:', error);
        }
      }

      // Remove GDK's on-disk tx/cache before destroying sessions — forces a full
      // Electrum rescan on next login. Only done for the Electrum-settings-change
      // path (reconnectNetworks), not wallet switch/delete, since it's slow — and
      // only for whichever network(s) actually had their effective URL change,
      // to avoid forcing a needless rescan on the untouched network.
      // GDK docs: GA_remove_account's actual removal only takes effect after
      // GA_destroy_session is called, so this must run before destroy().
      if (options?.wipeGdkCache?.liquid && this.liquidNetwork?.hasSession()) {
        try {
          logger.debug(LOG_TAG, 'Removing Liquid GDK account cache...');
          await this.liquidNetwork.removeAccount();
        } catch (error) {
          logger.error(LOG_TAG, 'Error removing Liquid GDK account cache:', error);
        }
      }

      if (options?.wipeGdkCache?.bitcoin && this.bitcoinNetwork?.hasSession()) {
        try {
          logger.debug(LOG_TAG, 'Removing Bitcoin GDK account cache...');
          await this.bitcoinNetwork.removeAccount();
        } catch (error) {
          logger.error(LOG_TAG, 'Error removing Bitcoin GDK account cache:', error);
        }
      }

      const disconnectPromises = [];

      // Destroy Liquid network session if exists
      if (this.liquidNetwork?.hasSession()) {
        logger.log(LOG_TAG, 'Destroying Liquid network session...');
        disconnectPromises.push(this.liquidNetwork.destroy());
      }

      // Destroy Bitcoin network session if exists
      if (this.bitcoinNetwork?.hasSession()) {
        logger.log(LOG_TAG, 'Destroying Bitcoin network session...');
        disconnectPromises.push(this.bitcoinNetwork.destroy());
      }

      // Destroy sessions in parallel
      if (disconnectPromises.length > 0) {
        await Promise.all(disconnectPromises);
        logger.log(LOG_TAG, '✓ All network sessions destroyed');
      } else {
        logger.log(LOG_TAG, 'No active sessions to destroy');
      }
    } catch (error) {
      logger.error(LOG_TAG, 'Error destroying network sessions:', error);
      // Don't throw - allow switch to continue even if cleanup fails
    }
  }

  /**
   * Update wallet name
   *
   * Updates the name of an existing wallet in secure storage and in-memory state.
   *
   * @param walletId - BIP32 fingerprint of the wallet to rename
   * @param newName - New wallet name (required, 3-23 characters)
   * @throws Error if wallet not found or update fails
   *
   * @example
   * await appService.updateWalletName('a1b2c3d4', 'My Bitcoin Wallet');
   */
  async updateWalletName(walletId: string, newName: string): Promise<void> {
    logger.log(LOG_TAG, `Updating wallet ${walletId} name to: ${newName}`);

    try {
      // 1. Validate new name
      const trimmedName = newName.trim();
      if (!trimmedName || trimmedName.length === 0) {
        throw new Error('Wallet name cannot be empty');
      }
      if (trimmedName.length < 3) {
        throw new Error('Wallet name must be at least 3 characters');
      }
      if (trimmedName.length > 23) {
        throw new Error('Wallet name must be 23 characters or less');
      }

      // 2. Load stored wallets from secure storage
      const walletsJson = await secureStorage.get(SecureStorageKeys.storedWalletsList);
      if (!walletsJson) {
        throw new Error('No stored wallets found');
      }

      // 3. Parse wallets list
      let wallets: StoredWallet[] = [];
      try {
        const parsed = JSON.parse(walletsJson);
        if (Array.isArray(parsed)) {
          wallets = parsed;
        }
      } catch (_parseError) {
        throw new Error('Failed to parse stored wallets');
      }

      // 4. Find wallet in list
      const walletIndex = wallets.findIndex(w => w.id === walletId);
      if (walletIndex === -1) {
        throw new Error(`Wallet with ID ${walletId} not found`);
      }

      // 5. Update wallet name
      const oldName = wallets[walletIndex].name;
      wallets[walletIndex] = {
        ...wallets[walletIndex],
        name: trimmedName,
      };

      // 6. Save updated wallets list to secure storage
      logger.log(LOG_TAG, 'Saving updated wallets list...');
      await secureStorage.save(SecureStorageKeys.storedWalletsList, JSON.stringify(wallets));

      // 7. Update in-memory state
      this.wallets = wallets;

      // 8. Update current wallet if it's the one being renamed
      if (this.currentWallet?.id === walletId) {
        this.currentWallet = wallets[walletIndex];
      }

      // 9. Notify listeners of state change
      this.notifyListeners();

      logger.log(LOG_TAG, `✓ Wallet name updated: "${oldName}" → "${trimmedName}"`);
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to update wallet name:', error);
      throw error;
    }
  }

  /**
   * Persist a new display order for the stored wallets list.
   *
   * @param orderedWalletIds - Every existing wallet ID, in the desired display order
   * @throws Error if orderedWalletIds isn't a reordering of the current wallet set
   *
   * @example
   * await appService.reorderWallets(['b2c3d4e5', 'a1b2c3d4']);
   */
  async reorderWallets(orderedWalletIds: string[]): Promise<void> {
    logger.log(LOG_TAG, 'Reordering wallets');

    try {
      // 1. Load stored wallets from secure storage
      const walletsJson = await secureStorage.get(SecureStorageKeys.storedWalletsList);
      if (!walletsJson) {
        throw new Error('No stored wallets found');
      }

      // 2. Parse wallets list
      let wallets: StoredWallet[] = [];
      try {
        const parsed = JSON.parse(walletsJson);
        if (Array.isArray(parsed)) {
          wallets = parsed;
        }
      } catch (_parseError) {
        throw new Error('Failed to parse stored wallets');
      }

      // 3. Validate orderedWalletIds is a reordering of the existing set
      if (orderedWalletIds.length !== wallets.length) {
        throw new Error('orderedWalletIds must include every stored wallet exactly once');
      }
      const walletsById = new Map(wallets.map(w => [w.id, w]));
      const reorderedWallets = orderedWalletIds.map(id => {
        const wallet = walletsById.get(id);
        if (!wallet) {
          throw new Error(`Wallet with ID ${id} not found`);
        }
        return wallet;
      });

      // 4. Save reordered wallets list to secure storage
      logger.log(LOG_TAG, 'Saving reordered wallets list...');
      await secureStorage.save(
        SecureStorageKeys.storedWalletsList,
        JSON.stringify(reorderedWallets),
      );

      // 5. Update in-memory state
      this.wallets = reorderedWallets;

      // 6. Notify listeners of state change
      this.notifyListeners();

      logger.log(LOG_TAG, '✓ Wallets reordered');
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to reorder wallets:', error);
      throw error;
    }
  }

  /**
   * Delete a wallet from the app
   *
   * This method permanently removes a wallet by:
   * 1. Purging its stored data, Lightning swap keys and JAN3 session
   * 2. Deleting the wallet's mnemonic from secure storage
   * 3. Removing the wallet from the wallets list
   * 4. Switching to another wallet if the deleted one was active
   * 5. Deleting its LWK database
   *
   * @param walletId - BIP32 fingerprint of the wallet to delete
   * @throws Error if wallet not found or deletion fails
   *
   * @example
   * await appService.deleteWallet('a1b2c3d4');
   */
  async deleteWallet(walletId: string): Promise<void> {
    logger.log(LOG_TAG, `Deleting wallet: ${walletId}`);

    try {
      // 1. Load current wallets from secure storage
      const walletsJson = await secureStorage.get(SecureStorageKeys.storedWalletsList);
      if (!walletsJson) {
        throw new Error('No stored wallets found');
      }

      // 2. Parse wallets list
      let wallets: StoredWallet[] = [];
      try {
        const parsed = JSON.parse(walletsJson);
        if (Array.isArray(parsed)) {
          wallets = parsed;
        }
      } catch (_parseError) {
        throw new Error('Failed to parse stored wallets');
      }

      // 3. Find wallet in list
      const wallet = wallets.find(w => w.id === walletId);
      if (!wallet) {
        throw new Error(`Wallet with ID ${walletId} not found`);
      }

      logger.log(LOG_TAG, `Deleting wallet: "${wallet.name}"`);

      await pluginRegistry.notifyWalletDelete(walletId);

      // Runs before the wallet leaves the list: if the app dies mid-purge the wallet is
      // still listed, so deleting it again finishes the job. Plugin secure cleanup must
      // succeed before its index is removed; the remaining purge steps are best-effort.
      await purgeWalletData(walletId, () => swapService.stopTrackingWallet(walletId));

      // 4. Delete wallet's mnemonic from secure storage
      logger.log(LOG_TAG, 'Deleting wallet mnemonic...');
      await secureStorage.delete(SecureStorageKeys.walletMnemonic(walletId));

      // 5. Remove wallet from list
      const updatedWallets = wallets.filter(w => w.id !== walletId);
      logger.log(LOG_TAG, `Remaining wallets: ${updatedWallets.length}`);

      // 6. Save updated wallets list
      await secureStorage.save(SecureStorageKeys.storedWalletsList, JSON.stringify(updatedWallets));

      // 7. Handle post-deletion logic
      if (updatedWallets.length === 0) {
        // Last wallet deleted - clear all data
        logger.log(LOG_TAG, 'Last wallet deleted, clearing all app data...');

        // Clear current wallet ID
        await secureStorage.delete(SecureStorageKeys.currentWalletId);

        // Disconnect from networks
        await this.disconnectNetworks();
        exchangeRateService.shutdown();

        // No wallet takes its place, so nothing re-initializes walletService and its
        // balances/history would otherwise outlive the wallet for the whole process.
        walletService.clearCurrentWalletState();

        // Update state
        this.currentWallet = null;
        this.wallets = [];

        logger.log(LOG_TAG, '✓ All wallets deleted, app reset to initial state');
      } else if (this.currentWallet?.id === walletId) {
        // The deleted wallet was the active one - switch to the first remaining wallet
        logger.log(LOG_TAG, `Switching to first remaining wallet: ${updatedWallets[0].name}`);

        // Update in-memory state first
        this.wallets = updatedWallets;

        // Switch to first wallet
        await this.switchWallet(updatedWallets[0].id);

        logger.log(LOG_TAG, '✓ Wallet deleted and switched to next wallet');
      } else {
        // A non-active wallet was deleted - keep the current wallet active, just
        // refresh the in-memory wallet list (switchWallet's reconnect + LWK re-sync
        // would be pure unnecessary cost here).
        logger.log(LOG_TAG, 'Deleted wallet was not active, staying on current wallet');

        this.wallets = updatedWallets;
      }

      // Only after networks disconnect — a running scan must not lose its sled dir mid-write.
      await this.deleteLwkDatabase(walletId);

      // 8. Notify listeners
      this.notifyListeners();

      logger.log(LOG_TAG, `✓ Wallet "${wallet.name}" deleted successfully`);
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to delete wallet:', error);
      throw error;
    }
  }

  /**
   * Add a wallet with given mnemonic
   *
   * This is the core wallet addition logic used by both createWallet (new mnemonic)
   * and restoreWallet (existing mnemonic).
   *
   * @param name - Wallet name (required, 3-23 characters)
   * @param mnemonic - BIP39 mnemonic phrase (12 or 24 words, space-separated)
   * @param description - Optional wallet description
   * @returns Object with walletId and mnemonic
   * @throws Error if wallet addition fails
   *
   * @example
   * const { walletId, mnemonic } = await appService.addWallet('My Wallet', mnemonic);
   */
  async addWallet(
    name: string,
    mnemonic: string,
    description?: string,
  ): Promise<{ walletId: string; mnemonic: string }> {
    logger.log(LOG_TAG, `Adding wallet: ${name}`);

    try {
      if (this.wallets.length >= MAX_WALLETS) {
        logger.log(LOG_TAG, 'Wallet limit reached');
        throw new WalletLimitReachedError();
      }

      // 1. Validate wallet name
      if (!name || name.trim().length === 0) {
        throw new Error('Wallet name cannot be empty');
      }
      if (name.length < 3) {
        throw new Error('Wallet name must be at least 3 characters');
      }
      if (name.length > 23) {
        throw new Error('Wallet name must be 23 characters or less');
      }

      // 2. Validate mnemonic
      const isValid = await this.validateMnemonic(mnemonic);
      if (!isValid) {
        throw new Error('Invalid mnemonic phrase');
      }

      // 3. Generate BIP32 fingerprint (wallet ID)
      logger.log(LOG_TAG, 'Generating wallet ID...');
      const walletId = await mnemonicService.generateWalletId(mnemonic);
      logger.log(LOG_TAG, `Generated wallet ID: ${walletId}`);

      // 4. Load existing wallets
      const walletsJson = await secureStorage.get(SecureStorageKeys.storedWalletsList);
      const existingWallets: StoredWallet[] = walletsJson ? JSON.parse(walletsJson) : [];

      // 5. Check for duplicate wallet ID
      const duplicate = existingWallets.find(w => w.id === walletId);
      if (duplicate) {
        logger.log(LOG_TAG, 'Wallet already exists!');
        throw new WalletAlreadyExistsError(walletId);
      }

      // 6. Save mnemonic to secure storage
      logger.log(LOG_TAG, 'Saving mnemonic to secure storage...');
      await secureStorage.save(SecureStorageKeys.walletMnemonic(walletId), mnemonic);

      // 7. Create wallet metadata
      const newWallet: StoredWallet = {
        id: walletId,
        name: name.trim(),
        createdAt: new Date().toISOString(),
        description: description?.trim(),
      };

      // 8. Add to wallets list
      const updatedWallets = [...existingWallets, newWallet];

      // 9. Save wallets list as JSON
      logger.log(LOG_TAG, 'Saving wallets list...');
      await secureStorage.save(SecureStorageKeys.storedWalletsList, JSON.stringify(updatedWallets));

      // 10. Update in-memory state
      this.wallets = updatedWallets;

      // 11. Notify listeners of state change
      this.notifyListeners();

      logger.log(LOG_TAG, `✓ Wallet added successfully: ${name}`);

      return { walletId, mnemonic };
    } catch (error) {
      // Rethrown for the caller to present — an invalid phrase or a duplicate wallet is a
      // handled outcome there, so this is not the place to declare it an application error.
      logger.warn(LOG_TAG, 'Could not add wallet:', error);
      throw error;
    }
  }

  /**
   * Create a new wallet with generated mnemonic
   *
   * Generates a new 12-word mnemonic and adds it as a wallet.
   *
   * @param name - Wallet name (required, 3-23 characters)
   * @param description - Optional wallet description
   * @returns Object with walletId and mnemonic for backup
   * @throws Error if wallet creation fails
   *
   * @example
   * const { walletId, mnemonic } = await appService.createWallet('My Wallet');
   * // Show mnemonic to user for backup
   * console.log('Backup this mnemonic:', mnemonic);
   */
  async createWallet(
    name: string,
    description?: string,
  ): Promise<{ walletId: string; mnemonic: string }> {
    logger.log(LOG_TAG, `Creating new wallet: ${name}`);

    try {
      // 1. Generate mnemonic via GDK
      logger.log(LOG_TAG, 'Generating mnemonic...');
      const mnemonic = await this.generateMnemonic();

      // 2. Add wallet with generated mnemonic
      return await this.addWallet(name, mnemonic, description);
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to create wallet:', error);
      throw error;
    }
  }

  /**
   * Restore a wallet from an existing mnemonic
   *
   * Same as addWallet, but marks the wallet as backed up — the user demonstrably
   * has the seed, so the backup reminder must not nag them.
   */
  async restoreWallet(
    name: string,
    mnemonic: string,
    description?: string,
  ): Promise<{ walletId: string; mnemonic: string }> {
    const result = await this.addWallet(name, mnemonic, description);

    try {
      await walletSettingsService.setValue(result.walletId, WalletSettingKeys.isBackedUp, 'true');
    } catch (error) {
      // Non-fatal: the wallet is restored; worst case the user gets a reminder.
      logger.error(LOG_TAG, 'Failed to mark restored wallet as backed up:', error);
    }

    return result;
  }

  /**
   * Reset initialization state (useful for testing or re-initialization)
   */
  reset(): void {
    this.initStatus = {
      isComplete: false,
    };
    this.currentWallet = null;
    this.wallets = [];
    this.initPromise = null;
    this.observable.clearListeners();
  }

  /**
   * Get Liquid network service
   */
  getLiquidNetwork(): NetworkService | null {
    return this.liquidNetwork;
  }

  /**
   * Get Bitcoin network service
   */
  getBitcoinNetwork(): NetworkService | null {
    return this.bitcoinNetwork;
  }

  // ============================================
  // WALLET PROFILE MANAGEMENT (used by AccountService)
  // ============================================

  /**
   * Mutate a single wallet in the in-memory list, persist, and notify.
   * Returns the updated wallet, or null if not found.
   */
  private async modifyWallet(
    walletId: string,
    mutate: (wallet: StoredWallet) => StoredWallet,
  ): Promise<StoredWallet | null> {
    const index = this.wallets.findIndex(w => w.id === walletId);
    if (index === -1) {
      return null;
    }

    this.wallets[index] = mutate(this.wallets[index]);

    await secureStorage.save(SecureStorageKeys.storedWalletsList, JSON.stringify(this.wallets));

    if (this.currentWallet?.id === walletId) {
      this.currentWallet = this.wallets[index];
    }

    this.notifyListeners();
    return this.wallets[index];
  }

  /**
   * Get a specific wallet by ID from in-memory state.
   */
  getWalletById(walletId: string): StoredWallet | null {
    return this.wallets.find(w => w.id === walletId) || null;
  }

  /**
   * Get wallets that have the given JAN3 user ID, excluding one wallet.
   * Used by AccountService to detect conflicting sessions.
   */
  getWalletsByUserId(userId: string, excludeWalletId: string): StoredWallet[] {
    return this.wallets.filter(w => w.id !== excludeWalletId && w.profileResponse?.id === userId);
  }

  /**
   * Store JAN3 profile in wallet metadata.
   */
  async updateWalletProfile(walletId: string, profile: StoredProfile): Promise<void> {
    const result = await this.modifyWallet(walletId, wallet => ({
      ...wallet,
      profileResponse: profile,
    }));

    if (!result) {
      logger.warn(LOG_TAG, `updateWalletProfile: wallet not found: ${walletId}`);
    }
  }

  /**
   * Clear JAN3 profile from wallet metadata.
   */
  async clearWalletProfile(walletId: string): Promise<void> {
    const result = await this.modifyWallet(walletId, wallet => ({
      ...wallet,
      profileResponse: undefined,
    }));

    if (!result) {
      logger.warn(LOG_TAG, `clearWalletProfile: wallet not found: ${walletId}`);
    }
  }

  // ============================================
  // SAMROCK (BTCPay Server) WALLET METADATA (used by SamRockService)
  // ============================================

  async addWalletSamRockLink(walletId: string, link: SamRockLinkRecord): Promise<void> {
    const result = await this.modifyWallet(walletId, wallet => ({
      ...wallet,
      samRockLinks: mergeSamRockLink(wallet.samRockLinks, link),
    }));

    if (!result) {
      logger.warn(LOG_TAG, `addWalletSamRockLink: wallet not found: ${walletId}`);
    }
  }

  async markWalletCreatedFor(walletId: string, createdFor: 'samrock'): Promise<void> {
    const result = await this.modifyWallet(walletId, wallet => ({
      ...wallet,
      createdFor,
    }));

    if (!result) {
      logger.warn(LOG_TAG, `markWalletCreatedFor: wallet not found: ${walletId}`);
    }
  }
}

// Export singleton instance
// IMPORTANT: All application business logic should be implemented in this service
// or in specialized services coordinated by this service
export const appService = new AppService();
