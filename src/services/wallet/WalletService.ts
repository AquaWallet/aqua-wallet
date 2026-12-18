/**
 * Wallet Service
 *
 * Central service for all wallet-related operations:
 * - Balance fetching and caching
 * - Transaction management
 * - Real-time updates via EventEmitter
 * - Automatic polling and GDK event handling
 *
 * Architecture:
 * - Asset definitions (immutable) stored separately from runtime state
 * - Balances and transactions stored in separate Maps
 */

import { EventEmitter } from 'events';
import { NetworkService, type BroadcastEvent } from '../network/NetworkService';
import {
  WalletEvent,
  Asset,
  AssetId,
  WALLET_ASSET_IDS,
  type AssetBalance,
  type SettledBalance,
} from './types';
import type { GdkTransaction } from '../gdk/models/GdkTransaction';
import type { GdkCreateTransactionResult, GdkUtxo } from '../gdk/models/GdkConfig';
import { GdkError, NETWORK_NOT_INITIALIZED } from '../gdk/errors';
import { logger } from '../../utils/logger';
import { exchangeRateService } from '../price/ExchangeRateService';
import { utilsService } from '../utils/UtilsService';
import { DisplayUnit } from '../utils/units';
import { secureStorage, SecureStorageKeys } from '../storage';
import { lwkService } from '../lwk/LwkService';
import { sideswapPayjoinService } from '../swap/sideswap/payjoin/SideswapPayjoinService';
import { getRegionalAssetIds } from './regionAssets';
import { transactionMetadataStorage } from '../transactions/TransactionMetadataStorage';
import { pendingTxFirstSeenStorage } from '../transactions/PendingTxFirstSeenStorage';
import { TransactionMetadataType, type FiatRateSnapshot } from '../transactions/types';
import type { SwapOrder } from '../swap/types';
import { buildLightningSendMetadata, type SendMetadataParams } from './sendMetadata';
import type { AssetPreferences } from '../settings/types';
import { withFeeEstimateTimeout } from './feeEstimateTimeout';
import {
  buildUtxoSnapshot,
  computeCorrections,
  computeOutflow,
  deriveChange,
  isSpendSettled,
  type AssetAmounts,
  type PendingSpend,
  type UtxoSnapshot,
} from './pendingBalance';
import { computeFiatValuation, isSameValuation, type FiatValuation } from './fiatValuation';
import { CurrencyCode } from '../utils/types';
import { resolveSpentOutpoints } from './txOutpoints';
import { walletSettingsService } from '../settings/WalletSettingsService';

const LOG_TAG = 'WalletService';

/**
 * Ghost SEND — held in memory only (never persisted). Inserted on a successful
 * broadcast so the tx shows as "sending" immediately, then removed once GDK
 * indexes the real on-chain tx (matched by txHash).
 */
// If GDK never indexes the tx (mempool eviction, double-spend from another
// device, persistent fetch failure), the ghost expires instead of rendering
// "sending" forever. Mirrors ATOMIC_GHOST_WINDOW_MS for ghost swaps.
//
// Bounds the balance correction too, on the same clock: a correction outliving its
// row (or the reverse) moves the balance while the list still disagrees.
export const GHOST_SEND_WINDOW_MS = 30 * 60 * 1000;

export interface GhostSend {
  txHash: string;
  assetId: AssetId;
  amount: number; // smallest unit, positive
  address: string;
  feeAmount?: number; // smallest unit
  // Fee is denominated in the sent asset (SideSwap Taxi pays the fee in L-USDt),
  // not L-BTC — so the ghost row formats it against the asset, like the receipt.
  feeInAsset?: boolean;
  timestamp: number; // ms since epoch
  // Rate/currency frozen at Confirm Send, so a list-tapped ghost keeps the send
  // currency + Value at Time instead of flipping to the global rate before indexing.
  fiatRateSnapshot?: FiatRateSnapshot;
}

export interface SendRequest {
  address: string;
  amount: number; // smallest unit of assetId
  assetId: AssetId;
  sendAll?: boolean;
  memo?: string;
  // Snapshot frozen by the caller at Confirm Send — persisted as-is, never recomputed here.
  fiatRateSnapshot?: FiatRateSnapshot;
  // Address shown in history when the on-chain recipient is an intermediary.
  destinationAddress?: string;
}

export interface TaxiSendRequest extends SendRequest {
  /** The L-USDt fee Review showed; the SideSwap-priced build is refused well above it. */
  approvedFee: number;
}

/**
 * A broadcast spend whose balance effect GDK has not fully applied yet.
 *
 * Separate from GhostSend on purpose: a ghost send is a *row*, alive until GDK lists
 * the tx; a pending spend is a *balance correction*, alive until GDK's UTXO set
 * reflects it — different events. An RBF replacement has a correction and no row.
 */
interface TrackedSpend extends PendingSpend {
  assetId: AssetId;
  timestamp: number; // ms since epoch
}

class WalletService extends EventEmitter {
  private liquidNetwork: NetworkService | null = null;
  private bitcoinNetwork: NetworkService | null = null;

  // Asset definitions (immutable, created once)
  private assets: Map<AssetId, Asset> = new Map();

  // Runtime state (mutable, updated by fetches)
  private balances: Map<AssetId, SettledBalance> = new Map();
  private transactions: Map<AssetId, GdkTransaction[]> = new Map();

  // Ghost sends (in-memory only) — see GhostSend
  private ghostSends: GhostSend[] = [];

  // Balance corrections for in-flight spends, keyed by txHash — see TrackedSpend
  private pendingSpends: Map<string, TrackedSpend> = new Map();
  private pendingBalanceTimers = new Map<string, NodeJS.Timeout>();

  // Bumped whenever the set of unapplied spends changes, or the wallet does. A fetch
  // captures it before its awaits and discards itself if it no longer matches — the
  // balances it read may already include a broadcast its snapshot never covered.
  private spendGeneration = 0;

  // Coalesces bursty refresh triggers onto one in-flight fetch
  private balanceFetch: Promise<void> | null = null;

  // Display corrections for in-flight spends, recomputed on registration and on every
  // balance fetch. utxoSnapshot is of the same generation as this.balances — null when
  // none exists (only fetched while spends are pending, so steady state costs nothing).
  private pendingCorrections: AssetAmounts = {};
  private utxoSnapshot: UtxoSnapshot | null = null;

  private pollInterval: NodeJS.Timeout | null = null;
  private readonly POLL_INTERVAL_MS = 5000;
  private isInitialized = false;
  private isBalancesLoaded = false;
  private fiatValuation: FiatValuation | null = null;
  private walletId: string | null = null;

  // Store event listener references for cleanup
  private networkEventListeners: {
    network: NetworkService;
    event: string;
    handler: (...args: unknown[]) => void;
  }[] = [];

  // Exchange rate listener reference for cleanup
  private exchangeRateUnsubscribe: (() => void) | null = null;

  /**
   * Initialize wallet service with network connections
   *
   * This can be called multiple times (e.g., when switching wallets).
   * It will clean up old network listeners and set up new ones.
   */
  initialize(liquid: NetworkService, bitcoin: NetworkService, walletId: string): void {
    const isWalletChange = this.isInitialized && this.walletId !== walletId;
    this.walletId = walletId;
    const isReinitialization = this.isInitialized;

    if (isReinitialization) {
      logger.log(LOG_TAG, 'Reinitializing with new wallet...');
      this.detachListeners();
    } else {
      logger.log(LOG_TAG, 'Initializing...');
    }

    // Set new networks
    this.liquidNetwork = liquid;
    this.bitcoinNetwork = bitcoin;

    // Initialize asset definitions (immutable)
    // Includes regional assets (DEPIX, EURX, MEXAS) so GDK balances/txs resolve correctly.
    // They default to hidden via isRemovable(); region selection controls visibility.
    this.assets = new Map(WALLET_ASSET_IDS.map((id): [AssetId, Asset] => [id, Asset.fromId(id)]));

    this.resetRuntimeMaps();

    this.resetPendingSpendState();

    this.fiatValuation = null;

    //this.startPolling();

    // Setup event listeners on new networks
    this.setupEventListeners();

    this.isInitialized = true;
    logger.log(LOG_TAG, isReinitialization ? '✓ Reinitialized' : '✓ Initialized');

    // On a wallet switch, push the cleared state to subscribers immediately —
    // otherwise mounted components keep the previous wallet's data until the
    // async refetch completes. Same-wallet reconnects (e.g. Electrum settings
    // save) stay silent so balances don't flash to zero during the rescan.
    if (isWalletChange) {
      this.emit(WalletEvent.BALANCE_UPDATED);
      this.emit(WalletEvent.TRANSACTIONS_UPDATED);
    }

    // Fetch initial balances and transactions
    this.fetchBalances();
    this.fetchTransactions();
  }

  /**
   * Zero the per-wallet runtime maps, one entry per known asset. Every reader indexes
   * these by asset id, so they are rebuilt rather than cleared.
   */
  private resetRuntimeMaps(): void {
    this.balances = new Map();
    this.transactions = new Map();
    this.isBalancesLoaded = false;
    for (const assetId of this.assets.keys()) {
      this.balances.set(assetId, { spendable: 0 });
      this.transactions.set(assetId, []);
    }
  }

  /** Drop the network and exchange-rate subscriptions this service registered. */
  detachListeners(): void {
    logger.log(LOG_TAG, `Removing ${this.networkEventListeners.length} network event listeners...`);
    for (const { network, event, handler } of this.networkEventListeners) {
      network.off(event, handler);
    }
    this.networkEventListeners = [];

    if (this.exchangeRateUnsubscribe) {
      this.exchangeRateUnsubscribe();
      this.exchangeRateUnsubscribe = null;
    }
  }

  private stopPolling(): void {
    if (!this.pollInterval) return;
    clearInterval(this.pollInterval);
    this.pollInterval = null;
  }

  /**
   * Drop the active wallet's runtime state after that wallet is deleted and no other
   * takes its place, so its balances and transaction history don't linger in memory
   * for the rest of the process.
   *
   * Unlike `destroy()` this keeps subscribers attached: the screens holding them
   * unmount asynchronously, and until they do they must still be able to render the
   * emptied state rather than go silently deaf.
   */
  clearCurrentWalletState(): void {
    logger.log(LOG_TAG, 'Clearing wallet state...');

    this.stopPolling();
    this.detachListeners();
    this.resetRuntimeMaps();
    this.resetPendingSpendState();

    this.liquidNetwork = null;
    this.bitcoinNetwork = null;
    this.fiatValuation = null;
    this.walletId = null;
    this.isInitialized = false;

    this.emit(WalletEvent.BALANCE_UPDATED);
    this.emit(WalletEvent.TRANSACTIONS_UPDATED);
    this.emit(WalletEvent.PRICE_UPDATED, 0);

    logger.log(LOG_TAG, '✓ Wallet state cleared');
  }

  /**
   * Start automatic polling every 5 seconds
   */
  private startPolling(): void {
    if (this.pollInterval) return;

    logger.log(LOG_TAG, 'Starting balance polling (every 5s)');
    this.fetchBalances();
    this.pollInterval = setInterval(() => this.fetchBalances(), this.POLL_INTERVAL_MS);
  }

  /**
   * Helper to add network event listener and track it for cleanup
   */
  private addNetworkListener(
    network: NetworkService,
    event: string,
    handler: (...args: unknown[]) => void,
  ): void {
    network.on(event, handler);
    this.networkEventListeners.push({ network, event, handler });
  }

  /**
   * Setup listeners for network events
   */
  private setupEventListeners(): void {
    logger.log(LOG_TAG, 'Setting up network event listeners...');

    const handleEvent =
      (event: WalletEvent, networkId: string) =>
      (...args: unknown[]) => {
        logger.log(LOG_TAG, `${networkId} ${event} event`);
        const data = (args[0] ?? {}) as Record<string, unknown>;
        if (event == WalletEvent.BLOCK) logger.log(LOG_TAG, 'Block data:', data);

        this.emit(event, { ...data, networkId });
        if (event === WalletEvent.TRANSACTION || event === WalletEvent.BLOCK) {
          this.fetchBalancesFresh();
          this.fetchTransactions();
        }
      };

    if (this.bitcoinNetwork) {
      this.addNetworkListener(
        this.bitcoinNetwork,
        'transaction',
        handleEvent(WalletEvent.TRANSACTION, 'bitcoin'),
      );
      this.addNetworkListener(
        this.bitcoinNetwork,
        'block',
        handleEvent(WalletEvent.BLOCK, 'bitcoin'),
      );
      this.addNetworkListener(this.bitcoinNetwork, 'broadcast', (...args: unknown[]) =>
        this.handleBroadcast(args[0] as BroadcastEvent),
      );
      this.addNetworkListener(this.bitcoinNetwork, 'network', (...args: unknown[]) => {
        const data = (args[0] ?? {}) as Record<string, unknown>;
        this.emit(WalletEvent.NETWORK_STATUS, { ...data, networkId: 'bitcoin' });
        if (data.current_state === 'connected') {
          this.fetchBalances();
          this.fetchTransactions();
        }
      });
    }

    if (this.liquidNetwork) {
      this.addNetworkListener(
        this.liquidNetwork,
        'transaction',
        handleEvent(WalletEvent.TRANSACTION, 'liquid'),
      );
      this.addNetworkListener(
        this.liquidNetwork,
        'block',
        handleEvent(WalletEvent.BLOCK, 'liquid'),
      );
      this.addNetworkListener(this.liquidNetwork, 'broadcast', (...args: unknown[]) =>
        this.handleBroadcast(args[0] as BroadcastEvent),
      );
      this.addNetworkListener(this.liquidNetwork, 'network', (...args: unknown[]) => {
        const data = (args[0] ?? {}) as Record<string, unknown>;
        this.emit(WalletEvent.NETWORK_STATUS, { ...data, networkId: 'liquid' });
        if (data.current_state === 'connected') {
          this.fetchBalances();
          this.fetchTransactions();
        }
      });
    }

    // Subscribe to exchange rate updates
    // When rate or currency changes, recalculate the fiat valuation
    this.exchangeRateUnsubscribe = exchangeRateService.subscribe(() => {
      this.recomputeFiatValuation();
    });

    logger.log(LOG_TAG, '✓ Network event listeners registered');
  }

  /**
   * Fetch balances for all assets.
   *
   * While spends are pending, the UTXO sets are fetched in the same pass so the
   * display corrections are always computed against a snapshot of the same
   * generation as the balances they adjust.
   */
  private async fetchBalances(): Promise<void> {
    // Bursty triggers (post-broadcast, tx/block notifications, reconnect) would
    // otherwise each pay a full UTXO fetch for the same snapshot.
    if (this.balanceFetch) return this.balanceFetch;

    // Release only our own latch: a wallet switch clears the field while this pass is
    // still running, and an unconditional reset would then free the successor's latch
    // and let a third trigger run concurrently with it.
    const pass: Promise<void> = this.runBalanceFetch().finally(() => {
      if (this.balanceFetch === pass) this.balanceFetch = null;
    });
    this.balanceFetch = pass;
    return pass;
  }

  /**
   * A fetch that observes the state at call time. An in-flight fetch captured its
   * pending spends before this caller changed them, so joining it would answer the
   * wrong question — queue behind it instead.
   */
  private async fetchBalancesFresh(): Promise<void> {
    if (this.balanceFetch) await this.balanceFetch.catch(() => {});
    return this.fetchBalances();
  }

  private async runBalanceFetch(): Promise<void> {
    logger.log(LOG_TAG, 'Balances update requested');

    const pending = this.activePendingSpends();
    const generation = this.spendGeneration;

    try {
      const [bitcoinBalances, liquidBalances, snapshot] = await Promise.all([
        this.bitcoinNetwork!.getBalance(),
        this.liquidNetwork!.getBalance(),
        pending.length > 0 ? this.fetchUtxoSnapshot(pending) : Promise.resolve(null),
      ]);

      // Nothing is committed unless the whole pass is coherent: NetworkService.getBalance
      // swallows its error and returns null, and a partial failure would pair one
      // generation's balances with another's correction.
      if (bitcoinBalances === null || liquidBalances === null) {
        logger.warn(LOG_TAG, 'Balance leg failed; keeping the previous generation');
        return;
      }
      if (pending.length > 0 && snapshot === null) {
        logger.warn(LOG_TAG, 'UTXO leg failed; keeping the previous generation');
        return;
      }
      // A spend registered or dropped mid-flight moved the ground under this pass: the
      // balances may already reflect a broadcast the snapshot was never asked about.
      // Applying either half would double-count it. Every broadcast queues a fresh pass
      // behind this one, so the coherent pair follows a moment later.
      if (this.spendGeneration !== generation) {
        logger.log(LOG_TAG, 'Pending spends changed mid-fetch; discarding this pass');
        return;
      }

      const wasLoaded = this.isBalancesLoaded;
      this.isBalancesLoaded = true;

      const changed: string[] = [];
      const allBalances = { ...bitcoinBalances, ...liquidBalances };

      // GDK lists an asset only while the wallet holds a UTXO of it (the policy asset is
      // always present), so a missing key means the asset was spent to zero.
      for (const asset of this.assets.values()) {
        const newBalance = allBalances[asset.toLiquidId()] || 0;
        if (this.balances.get(asset.id)?.spendable === newBalance) continue;

        this.balances.set(asset.id, { spendable: newBalance });
        changed.push(asset.ticker);
      }

      this.utxoSnapshot = snapshot;
      const correctionsChanged = this.refreshPendingCorrections();

      // An all-zero wallet never has a diff to report, but subscribers still need the
      // first-fetch-complete signal to leave their loading state.
      if (changed.length > 0 || correctionsChanged || !wasLoaded) {
        this.notifyBalanceUpdated();
        logger.log(LOG_TAG, `Balance updated: ${changed.join(', ')} | ${this.formatLog()}`);
      }
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to fetch balances:', error);
    }
  }

  private activePendingSpends(): TrackedSpend[] {
    const cutoff = Date.now() - GHOST_SEND_WINDOW_MS;
    return [...this.pendingSpends.values()].filter(p => p.timestamp > cutoff);
  }

  /**
   * UTXO snapshot for the networks the pending spends touch. Returns null on failure
   * so the caller can keep the previous corrections instead of mixing generations.
   */
  private async fetchUtxoSnapshot(pending: readonly TrackedSpend[]): Promise<UtxoSnapshot | null> {
    const onBitcoin = pending.some(p => Asset.fromId(p.assetId).isBitcoinNetwork());
    const onLiquid = pending.some(p => !Asset.fromId(p.assetId).isBitcoinNetwork());

    try {
      const [liquidUtxos, bitcoinUtxos] = await Promise.all([
        onLiquid ? this.liquidNetwork!.getUnspentOutputs(0) : Promise.resolve({}),
        onBitcoin ? this.bitcoinNetwork!.getUnspentOutputs(0) : Promise.resolve({}),
      ]);

      const entries: { txHash: string; vout: number; assetId: AssetId; amount: number }[] = [];
      for (const utxosByAsset of [liquidUtxos, bitcoinUtxos] as Record<string, GdkUtxo[]>[]) {
        for (const [liquidId, utxos] of Object.entries(utxosByAsset)) {
          const asset = Asset.fromLiquidId(liquidId);
          if (!this.assets.has(asset.id)) continue;
          for (const utxo of utxos) {
            entries.push({
              txHash: utxo.txhash,
              vout: utxo.pt_idx,
              assetId: asset.id,
              amount: utxo.satoshi,
            });
          }
        }
      }
      return buildUtxoSnapshot(
        entries,
        pending.map(p => p.txHash),
      );
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to fetch UTXOs for pending corrections:', error);
      return null;
    }
  }

  /** Recompute display corrections. Returns whether they changed. */
  private refreshPendingCorrections(): boolean {
    this.retireSettledPendingSpends();

    const pending = this.activePendingSpends();
    const next = computeCorrections(pending, this.utxoSnapshot);
    if (pending.length === 0) this.utxoSnapshot = null;

    const previous = this.pendingCorrections;
    this.pendingCorrections = next;

    const keys = new Set([...Object.keys(previous), ...Object.keys(next)]);
    return [...keys].some(key => previous[key as AssetId] !== next[key as AssetId]);
  }

  /**
   * Delete every spend the evidence says GDK has applied. Deletion doubles as the
   * settlement latch: snapshots only cover the spends still pending when they were
   * taken, so a settled-but-kept entry would read as unsettled against the next one
   * and re-apply a correction the balance already includes.
   *
   * A spend whose outpoints could not be determined can never be proven settled by
   * the UTXO set, so it falls back to the weaker signal: GDK listing the tx.
   */
  private retireSettledPendingSpends(): void {
    // A correction that never settles still has to go: its row is gone by 30 minutes,
    // and nothing else would ever remove the entry.
    const expiry = Date.now() - GHOST_SEND_WINDOW_MS;
    for (const [txHash, spend] of this.pendingSpends) {
      if (spend.timestamp > expiry) continue;
      logger.warn(LOG_TAG, `Pending spend expired without settling: txHash=${txHash}`);
      this.pendingSpends.delete(txHash);
      this.clearPendingBalanceTimer(txHash);
    }

    const snapshot = this.utxoSnapshot;
    const retired = [...this.pendingSpends.values()].filter(
      p =>
        (snapshot !== null && isSpendSettled(p, snapshot)) ||
        (p.spentOutpoints.length === 0 && this.isListedByGdk(p.txHash)),
    );
    if (retired.length === 0) return;

    for (const spend of retired) {
      this.pendingSpends.delete(spend.txHash);
      this.clearPendingBalanceTimer(spend.txHash);
    }
    logger.log(
      LOG_TAG,
      `Pending spends settled: ${retired.length} retired (${this.pendingSpends.size} tracked)`,
    );
  }

  /**
   * Fetch transactions for all assets
   * Fetches from both networks and distributes to respective assets based on satoshi field
   */
  private async fetchTransactions(): Promise<void> {
    logger.log(LOG_TAG, 'Transactions update requested');
    const fetchWalletId = this.walletId;

    try {
      // Fetch transactions from both networks in parallel
      const [bitcoinTransactions, liquidTransactions] = await Promise.all([
        this.bitcoinNetwork!.getTransactions(),
        this.liquidNetwork!.getTransactions(),
      ]);

      // Awaited before the clear: an overlapping fetch must not land between clearing and refilling.
      const allTransactions = await this.withFirstSeenTimes(
        [...bitcoinTransactions, ...liquidTransactions],
        fetchWalletId,
      );

      // Clear all existing transactions
      for (const assetId of this.transactions.keys()) {
        this.transactions.set(assetId, []);
      }

      // Distribute transactions to assets

      if (fetchWalletId && fetchWalletId === this.walletId && allTransactions.length > 0) {
        walletSettingsService.markHasReceivedFunds(fetchWalletId).catch(error => {
          logger.error(LOG_TAG, 'Failed to record received funds', error);
        });
      }

      for (const tx of allTransactions) {
        if (tx.satoshi) {
          for (const [liquidId] of Object.entries(tx.satoshi)) {
            const asset = Asset.fromLiquidId(liquidId);
            if (asset && this.transactions.has(asset.id)) {
              this.transactions.get(asset.id)!.push(tx);
            }
          }
        }
      }

      // Sort each asset's transactions by date (newest first)
      for (const [_assetId, txs] of this.transactions) {
        txs.sort((a, b) => (b.created_at_ts || 0) - (a.created_at_ts || 0));
      }

      // Drop ghost sends now that the real tx is indexed
      this.dropGhostSends();

      this.emit(WalletEvent.TRANSACTIONS_UPDATED);

      // Log per-asset counts with pending breakdown
      const pending = allTransactions.filter(tx => !tx.block_height).length;
      const confirmed = allTransactions.length - pending;
      const txCounts = Array.from(this.assets.entries())
        .map(([id, a]) => `${a.ticker}: ${this.transactions.get(id)?.length ?? 0}`)
        .join(', ');
      logger.log(
        LOG_TAG,
        `Transactions updated: ${txCounts} (${pending} pending, ${confirmed} confirmed, ${this.ghostSends.length} ghost)`,
      );
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to fetch transactions:', error);
    }
  }

  /**
   * GDK stamps an unconfirmed tx with the time of each fetch, which moves a pending row forward on
   * every refresh and leaves pending rows in arbitrary order. Use when the tx was first seen.
   */
  private async withFirstSeenTimes(
    txs: GdkTransaction[],
    walletId: string | null,
  ): Promise<GdkTransaction[]> {
    if (!walletId) return txs;

    const now = Date.now();
    const pending = new Map<string, number>();
    const confirmed = new Set<string>();
    for (const tx of txs) {
      if (!tx.txhash) continue;
      if (tx.block_height) {
        confirmed.add(tx.txhash);
      } else {
        const broadcastAt = this.ghostSends.find(g => g.txHash === tx.txhash)?.timestamp;
        pending.set(tx.txhash, broadcastAt ?? now);
      }
    }

    try {
      const firstSeen = await pendingTxFirstSeenStorage.sync(walletId, { pending, confirmed }, now);
      return txs.map(tx => {
        const firstSeenAt = !tx.block_height && tx.txhash ? firstSeen.get(tx.txhash) : undefined;
        // created_at_ts is in microseconds
        return firstSeenAt === undefined ? tx : { ...tx, created_at_ts: firstSeenAt * 1000 };
      });
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to resolve pending first-seen times', error);
      return txs;
    }
  }

  private recomputeFiatValuation(): void {
    const rate = exchangeRateService.getGlobalRate();
    let valuation: FiatValuation | null = null;
    // Nothing is published before the first balance pass: a same-wallet reconnect stays silent
    // during the rescan instead of showing zeroed rows (see initialize).
    if (rate !== null && this.isBalancesLoaded) {
      try {
        valuation = computeFiatValuation(
          {
            currency: rate.currency,
            usdRateAvailable:
              rate.currency === CurrencyCode.USD ||
              exchangeRateService.getCachedRateFor(CurrencyCode.USD) !== null,
            balances: Array.from(this.assets, ([assetId, asset]) => ({
              asset,
              // Display value: the home-screen figures must not dip while a send is in flight
              balance: this.getBalance(assetId)?.displayBalance ?? 0,
            })),
          },
          {
            satoshiToFiat: satoshi => exchangeRateService.satoshiToFiat(satoshi),
            usdToFiat: usd => exchangeRateService.usdToFiat(usd),
            fromSmallestUnit: (smallestUnit, asset) =>
              utilsService.units.convertFromSmallestUnit(smallestUnit, asset, DisplayUnit.BTC),
          },
        );
      } catch (error) {
        logger.error(LOG_TAG, 'Failed to calculate the fiat valuation:', error);
        return;
      }
    }

    // Exchange-rate polling can notify when nothing on screen changes — don't wake
    // subscribers for an identical valuation.
    if (isSameValuation(this.fiatValuation, valuation)) {
      return;
    }
    this.fiatValuation = valuation;
    this.emit(WalletEvent.PRICE_UPDATED, valuation?.total ?? null);
  }

  /**
   * Format balances for console logging
   */
  private formatLog(): string {
    return Array.from(this.assets.entries())
      .map(([id, a]) => `${a.ticker}: ${this.balances.get(id)?.spendable ?? 0} sats`)
      .join(', ');
  }

  /**
   * Get all assets
   */
  getAssets(): Asset[] {
    return Array.from(this.assets.values());
  }

  /**
   * Get asset by ID
   */
  getAsset(id: AssetId): Asset | undefined {
    return this.assets.get(id);
  }

  /**
   * Get balance for an asset.
   *
   * `displayBalance` is the value to show: while a broadcast spend is in flight it
   * carries the pending correction that hides GDK's mid-flight view (spent inputs
   * gone, own change not yet credited — or, for txs broadcast outside the session,
   * a spend GDK has not noticed). `spendable` stays GDK-verbatim — validation, fee
   * affordability and max-amount math must use that one.
   */
  getBalance(id: AssetId): AssetBalance | undefined {
    const settled = this.balances.get(id);
    if (!settled) return undefined;

    const correction = this.pendingCorrections[id] ?? 0;
    return { ...settled, displayBalance: Math.max(0, settled.spendable + correction) };
  }

  /**
   * Get transactions for an asset
   */
  getTransactions(id: AssetId): GdkTransaction[] {
    return this.transactions.get(id) ?? [];
  }

  /**
   * Whether the current wallet has at least one transaction on any asset.
   * Not persisted, so an offline session reports false until the first
   * successful fetch.
   */
  hasAnyTransaction(): boolean {
    for (const txs of this.transactions.values()) {
      if (txs.length > 0) return true;
    }
    return false;
  }

  /**
   * Ghost sends for an asset (in-memory only). Rendered as "sending" rows until
   * GDK indexes the real tx, then dropped by dropGhostSends.
   */
  getGhostSends(assetId: AssetId): GhostSend[] {
    const cutoff = Date.now() - GHOST_SEND_WINDOW_MS;
    return this.ghostSends.filter(p => p.assetId === assetId && p.timestamp > cutoff);
  }

  /** Insert a "sending" row. No-op if the txHash already has one. */
  private addGhostSend(send: GhostSend): void {
    if (this.ghostSends.some(p => p.txHash === send.txHash)) return;
    this.ghostSends.push(send);
    logger.log(
      LOG_TAG,
      `Ghost send added: txHash=${send.txHash}, asset=${send.assetId}, amount=${send.amount} ` +
        `(${this.ghostSends.length} tracked)`,
    );
    this.emit(WalletEvent.TRANSACTIONS_UPDATED);
  }

  /**
   * Register the balance correction for a broadcast spend. No-op if already tracked.
   * Separate from addGhostSend on purpose — see TrackedSpend for the row/correction split.
   */
  private trackPendingSpend(spend: TrackedSpend): void {
    if (this.pendingSpends.has(spend.txHash)) return;
    this.pendingSpends.set(spend.txHash, spend);
    this.spendGeneration++;
    logger.log(
      LOG_TAG,
      `Pending spend tracked: txHash=${spend.txHash}, asset=${
        spend.assetId
      }, outflow=${JSON.stringify(spend.outflow)}, change=${JSON.stringify(spend.change)}, inputs=${
        spend.spentOutpoints.length
      } (${this.pendingSpends.size} tracked)`,
    );

    // The correction must reach subscribers now, not only once the post-broadcast
    // fetch resolves — including the header total, which is derived from it.
    this.refreshPendingCorrections();
    this.notifyBalanceUpdated();

    // Corrections normally retire on UTXO evidence, but the window backstop lapses on
    // a clock — and nothing else is guaranteed to run at that instant, since the cutoff
    // is only re-read on the next refresh. Wake subscribers at the boundary, together
    // with the row that expires on the same one.
    this.pendingBalanceTimers.set(
      spend.txHash,
      setTimeout(() => {
        this.pendingBalanceTimers.delete(spend.txHash);
        if (this.refreshPendingCorrections()) this.notifyBalanceUpdated();
      }, GHOST_SEND_WINDOW_MS),
    );
  }

  /** The fiat valuation is derived from the balances, so it always moves with them. */
  private notifyBalanceUpdated(): void {
    this.recomputeFiatValuation();
    this.emit(WalletEvent.BALANCE_UPDATED);
  }

  /**
   * Drop everything tracking an in-flight spend. Shared by the wallet switch and the
   * teardown: neither a row nor a correction may survive into the next wallet, and the
   * generation bump stops a fetch still in flight from writing the previous wallet's
   * balances into this one. The coalescing latch goes too — fetchBalances() hands back
   * whatever is in flight, so a wedged GDK handler would otherwise pin every later
   * caller to a promise that never settles.
   */
  private resetPendingSpendState(): void {
    this.ghostSends = [];
    this.pendingSpends.clear();
    this.spendGeneration++;
    this.balanceFetch = null;
    this.clearPendingBalanceTimers();
    this.pendingCorrections = {};
    this.utxoSnapshot = null;
  }

  private clearPendingBalanceTimer(txHash: string): void {
    const timer = this.pendingBalanceTimers.get(txHash);
    if (!timer) return;
    clearTimeout(timer);
    this.pendingBalanceTimers.delete(txHash);
  }

  private clearPendingBalanceTimers(): void {
    for (const timer of this.pendingBalanceTimers.values()) clearTimeout(timer);
    this.pendingBalanceTimers.clear();
  }

  private buildPendingSpendData(params: {
    asset: Asset;
    amount: number;
    feeAmount?: number;
    feeInAsset?: boolean;
    createdTx?: GdkCreateTransactionResult;
    rawHex?: string;
  }): Pick<PendingSpend, 'outflow' | 'change' | 'spentOutpoints'> {
    const { asset, amount, feeAmount, feeInAsset, createdTx, rawHex } = params;

    const outflow = computeOutflow({ asset, amount, feeAmount, feeInAsset });

    const inputs = createdTx?.transaction_inputs ?? [];
    const spentOutpoints = resolveSpentOutpoints(inputs, rawHex, asset.isLiquidNetwork());

    const change = deriveChange({
      asset,
      outflow,
      changeAmount: createdTx?.change_amount,
      inputs,
      enabledAssets: new Set(this.assets.keys()),
    });

    // Both fallbacks are silent by construction, so say so — a correction without
    // outpoints can never be proven settled, and one without change re-shows the dip.
    if (spentOutpoints.length === 0) {
      logger.warn(
        LOG_TAG,
        'No spent outpoints for pending spend — correction cannot be settled by UTXO evidence',
      );
    }
    // Only when neither source was available. A greedy sweep or an exact-amount spend
    // legitimately derives zero change, and warning there fires on every "Use All
    // Funds" with a message whose both halves are false.
    if (createdTx && inputs.length === 0 && !createdTx.change_amount) {
      logger.warn(
        LOG_TAG,
        'create_transaction reply carried neither change_amount nor transaction_inputs — pending change credit skipped',
      );
    }

    return { outflow, change, spentOutpoints };
  }

  /**
   * Drop a ghost row and its correction by txHash. Used by RBF, whose replaced hash
   * never gets indexed, so neither would ever retire on its own.
   */
  private forgetSpend(txHash: string): void {
    const hadRow = this.ghostSends.some(p => p.txHash === txHash);
    this.ghostSends = this.ghostSends.filter(p => p.txHash !== txHash);
    const hadCorrection = this.pendingSpends.delete(txHash);
    if (!hadRow && !hadCorrection) return;

    this.clearPendingBalanceTimer(txHash);
    logger.log(LOG_TAG, `Spend forgotten: txHash=${txHash}`);

    if (hadRow) this.emit(WalletEvent.TRANSACTIONS_UPDATED);
    if (!hadCorrection) return;

    // Dropping a correction changes the displayed balance as surely as adding one, so it
    // publishes here rather than relying on the caller to follow up.
    this.spendGeneration++;
    if (this.refreshPendingCorrections()) this.notifyBalanceUpdated();
  }

  /**
   * Register the correction for anything broadcast through a NetworkService.
   *
   * Subscribed rather than called, so a new broadcast site cannot forget: the Lightning
   * lockup and both peg legs go through the same GDK call as an ordinary send, and are
   * as exposed to the un-credited change as the send itself.
   */
  private handleBroadcast({ txHash, spend }: BroadcastEvent): void {
    const asset = this.assets.get(spend.assetId);
    if (!asset) return;

    const inputs = spend.createdTx?.transaction_inputs ?? [];
    const data =
      spend.kind === 'replacement'
        ? {
            // The original spend is already applied; a replacement only widens the fee,
            // and shrinks the change it already credited by the same amount.
            outflow: spend.feeDelta > 0 ? { [spend.assetId]: spend.feeDelta } : {},
            change: spend.feeDelta > 0 ? { [spend.assetId]: -spend.feeDelta } : {},
            spentOutpoints: resolveSpentOutpoints(inputs, spend.rawHex, asset.isLiquidNetwork()),
          }
        : this.buildPendingSpendData({
            asset,
            amount: spend.amount,
            feeAmount: spend.feeAmount,
            feeInAsset: spend.feeInAsset,
            createdTx: spend.createdTx,
            rawHex: spend.rawHex,
          });

    this.trackPendingSpend({ txHash, assetId: spend.assetId, timestamp: Date.now(), ...data });

    // Every broadcast needs the follow-up read: the registration invalidated any pass
    // in flight, and without a successor its balances are simply dropped.
    this.refreshAfterBroadcast();
  }

  private refreshAfterBroadcast(): void {
    // Fresh: the spend was just registered, and an in-flight fetch predates it
    this.fetchBalancesFresh();
    this.fetchTransactions();
  }

  /**
   * Drop the "sending" row once GDK lists the real tx, and drop expired rows.
   *
   * Dropping the row does not retire the balance correction — that waits for UTXO
   * evidence in retireSettledPendingSpends, against a freshly fetched balance. The
   * correction outliving its row is the normal case, not an edge one.
   */
  private dropGhostSends(): void {
    if (this.ghostSends.length === 0) return;
    const before = this.ghostSends.length;
    const cutoff = Date.now() - GHOST_SEND_WINDOW_MS;
    let newlyListed = 0;

    this.ghostSends = this.ghostSends.filter(p => {
      if (p.timestamp <= cutoff) {
        logger.warn(LOG_TAG, `Ghost send expired without GDK indexing it: txHash=${p.txHash}`);
        return false;
      }
      if (this.isListedByGdk(p.txHash)) {
        logger.log(
          LOG_TAG,
          `Ghost send replaced by real GDK tx: txHash=${p.txHash}, asset=${p.assetId}`,
        );
        newlyListed++;
        return false;
      }
      return true;
    });

    if (this.ghostSends.length !== before) {
      logger.log(LOG_TAG, `Ghost sends: ${before} → ${this.ghostSends.length}`);
    }
    if (newlyListed > 0) {
      // Fresh, so the correction retires against a snapshot taken after the rows went.
      // Expiry does not need this: that correction lapses on its own clock.
      this.fetchBalancesFresh();
    }
  }

  private isListedByGdk(txHash: string): boolean {
    for (const txs of this.transactions.values()) {
      if (txs.some(t => t.txhash === txHash)) return true;
    }
    return false;
  }

  /**
   * The wallet's fiat values in the currency they carry, or `null` until a balance fetch has
   * completed and a rate is cached.
   */
  getFiatValuation(): FiatValuation | null {
    return this.fiatValuation;
  }

  /**
   * Refresh balances and transactions (for pull-to-refresh)
   */
  async refresh(): Promise<Asset[]> {
    await Promise.all([this.fetchBalances(), this.fetchTransactions()]);
    return Array.from(this.assets.values());
  }

  /**
   * Compute updated asset preferences after a region change.
   *
   * - Enables assets for the new region (assigns next positive order)
   * - Disables assets from the previous region only if their balance is 0
   * - Returns null if no changes are needed
   */
  updateRegionAssetPreferences(
    previousRegion: string | undefined,
    newRegion: string,
    currentPrefs: AssetPreferences,
  ): AssetPreferences | null {
    const toEnable = new Set(getRegionalAssetIds(newRegion));
    const toDisable = previousRegion
      ? getRegionalAssetIds(previousRegion).filter(id => !toEnable.has(id))
      : [];

    const updated: AssetPreferences = { ...currentPrefs };
    let changed = false;

    // Enable new regional assets
    for (const assetId of toEnable) {
      const pref = updated[assetId];
      if (!pref || pref.order <= 0) {
        const maxOrder = Math.max(
          0,
          ...Object.values(updated)
            .map(p => p.order)
            .filter(o => o > 0),
        );
        updated[assetId] = { order: maxOrder + 1 };
        changed = true;
        logger.log(LOG_TAG, `Region change: enabling ${assetId}`);
      }
    }

    // Disable old regional assets (only if balance is 0)
    for (const assetId of toDisable) {
      const pref = updated[assetId];
      if (pref && pref.order > 0) {
        // Display value: this persists a preference, so a momentary mid-send dip must
        // never be read as "the user no longer holds this asset"
        const balance = this.getBalance(assetId)?.displayBalance ?? 0;
        if (balance === 0) {
          updated[assetId] = { order: -1 };
          changed = true;
          logger.log(LOG_TAG, `Region change: disabling ${assetId} (zero balance)`);
        } else {
          logger.log(LOG_TAG, `Region change: keeping ${assetId} (balance: ${balance})`);
        }
      }
    }

    return changed ? updated : null;
  }

  /**
   * Cleanup and destroy service
   */
  destroy(): void {
    logger.log(LOG_TAG, 'Destroying...');

    this.stopPolling();
    this.detachListeners();

    // Remove all WalletService event listeners
    this.removeAllListeners();

    // Clear state
    this.assets.clear();
    this.balances.clear();
    this.transactions.clear();
    this.resetPendingSpendState();
    this.liquidNetwork = null;
    this.bitcoinNetwork = null;
    this.fiatValuation = null;
    this.isInitialized = false;

    logger.log(LOG_TAG, '✓ Destroyed and cleaned up');
  }

  /**
   * Check if service is initialized
   */
  get initialized(): boolean {
    return this.isInitialized;
  }

  /**
   * Whether a balance fetch has completed since the current wallet's runtime state was
   * last reset — false while the seeded zero placeholders (`resetRuntimeMaps`) are still
   * the only data available.
   */
  get balancesLoaded(): boolean {
    return this.isBalancesLoaded;
  }

  /**
   * Get mnemonic (seed phrase) for a wallet
   * Returns array of words or null if not found
   */
  async getMnemonic(walletId: string): Promise<string[] | null> {
    try {
      const mnemonic = await secureStorage.get(SecureStorageKeys.walletMnemonic(walletId));

      if (mnemonic) {
        return mnemonic.split(' ');
      }
      return null;
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to get mnemonic:', error);
      return null;
    }
  }

  /**
   * Get a receive address for a specific asset
   *
   * High-level API for getting receive addresses.
   * Automatically determines the correct network based on asset ID.
   *
   * @param assetId - Asset ID (e.g., AssetId.BTC, AssetId.LBTC, AssetId.USDT_LIQUID)
   * @returns Address details or null if unavailable
   * @example
   * ```typescript
   * const result = await walletService.getReceiveAddress(AssetId.BTC);
   * if (result) {
   *   console.log('Address:', result.address); // bc1q...
   * }
   * ```
   */
  async getReceiveAddress(
    assetId: AssetId,
  ): Promise<{ address: string; pointer?: number; branch?: number } | null> {
    logger.log(LOG_TAG, `[getReceiveAddress] Getting address for asset: ${assetId}`);

    // Determine which network to use based on asset
    const network = this.getNetworkForAsset(assetId);
    if (!network) {
      logger.error(LOG_TAG, `[getReceiveAddress] No network available for asset: ${assetId}`);
      return null;
    }

    try {
      const result = await network.getReceiveAddress();
      if (result) {
        logger.log(LOG_TAG, '[getReceiveAddress] Success');
      }
      return result;
    } catch (error) {
      logger.error(LOG_TAG, '[getReceiveAddress] Error:', error);
      return null;
    }
  }

  /**
   * Get the appropriate network service for an asset
   *
   * @param assetId - Asset ID
   * @returns NetworkService for the asset's network, or null if not available
   */
  private getNetworkForAsset(assetId: AssetId): NetworkService | null {
    const asset = Asset.fromId(assetId);
    // Bitcoin network assets
    if (asset.isBTC()) {
      return this.bitcoinNetwork;
    }

    // All other assets are on Liquid network
    return this.liquidNetwork;
  }

  // ==========================================
  // TRANSACTION METHODS
  // ==========================================

  /**
   * Send an asset transaction
   *
   * Handles the complete send flow: create -> blind (Liquid) -> sign -> broadcast
   *
   * @param params - Send parameters
   * @returns Transaction ID and the actual fee GDK charged (smallest unit)
   * @example
   * ```typescript
   * const { txId, feeAmount } = await walletService.sendTransaction({
   *   address: 'bc1q...',
   *   amount: 100000, // satoshi
   *   assetId: AssetId.BTC,
   *   feeRate: 5, // Sat/vB
   * });
   * ```
   */
  /**
   * Creates and signs a Liquid transaction, returning the signed tx object and
   * the raw hex string. Shared by sendTransaction (Liquid path) and
   * signLiquidTransaction so the two don't duplicate build/blind/sign logic.
   */
  private async _createSignedLiquidTx(params: {
    address: string;
    amount: number;
    assetId: AssetId;
    feeRate: number;
    sendAll?: boolean;
    memo?: string;
  }): Promise<{
    signedTx: unknown;
    rawHex: string;
    createdTx: GdkCreateTransactionResult;
    fee: number;
    sendAmount: number;
  }> {
    const { address, amount, assetId, feeRate, sendAll = false, memo } = params;

    const asset = this.assets.get(assetId);
    if (!asset) throw new Error(`Unknown asset: ${assetId}`);
    if (!this.liquidNetwork) throw new GdkError(NETWORK_NOT_INITIALIZED);

    const addressee = { address, satoshi: amount, asset_id: asset.toLiquidId() };

    const createdTx = await this.liquidNetwork.createTransaction({
      addressees: [addressee],
      feeRate,
      sendAll,
      memo,
    });
    if (createdTx?.error) throw new GdkError(createdTx.error);

    const signedTx = (await this.liquidNetwork.signTransaction(createdTx, true)) as {
      transaction?: string;
      error?: string;
    } | null;
    if (signedTx?.error) throw new GdkError(signedTx.error);

    const rawHex = signedTx?.transaction;
    if (!rawHex) throw new Error('Signed Liquid tx has no transaction field');

    return {
      signedTx,
      rawHex,
      createdTx,
      fee: createdTx.fee,
      sendAmount: createdTx.addressees?.[0]?.satoshi || 0,
    };
  }

  /**
   * Creates and signs a Liquid transaction without broadcasting.
   * Returns the raw signed transaction hex for submission to a third-party API.
   * Used by the lightning address edit flow (Ankara submit-raw-tx).
   */
  async signLiquidTransaction(params: {
    address: string;
    amount: number;
    assetId: AssetId;
    feeRate: number;
  }): Promise<string> {
    logger.log(LOG_TAG, 'signLiquidTransaction', {
      amount: params.amount,
      assetId: params.assetId,
    });
    const { rawHex } = await this._createSignedLiquidTx(params);
    return rawHex;
  }

  async sendTransaction(
    params: SendRequest & {
      feeRate: number; // Sat/vB (NetworkService converts to sat/kB for GDK)
    },
  ): Promise<{ txId: string; feeAmount?: number; sentAmount?: number }> {
    const {
      address,
      amount,
      assetId,
      feeRate,
      sendAll = false,
      memo,
      fiatRateSnapshot,
      destinationAddress = address,
    } = params;

    // Determine which network to use
    const asset = this.assets.get(assetId);
    if (!asset) {
      throw new Error(`Unknown asset: ${assetId}`);
    }
    const isLiquid = asset.isLiquidNetwork();
    const network = isLiquid ? this.liquidNetwork : this.bitcoinNetwork;

    if (!network) {
      throw new GdkError(`Network not initialized for asset ${assetId}`);
    }

    logger.log(LOG_TAG, 'Starting send transaction', {
      amount,
      assetId,
      feeRate,
      sendAll,
      isLiquid,
    });

    try {
      let signedTx: unknown;
      let createdTx: GdkCreateTransactionResult;
      let rawHex: string | undefined;
      let feeAmount: number | undefined;
      // GDK-resolved recipient amount — authoritative for greedy sweeps, where the
      // addressee's input satoshi is ignored.
      let sentAmount: number | undefined;

      if (isLiquid) {
        // Use shared helper so Liquid build/blind/sign logic lives in one place
        const created = await this._createSignedLiquidTx({
          address,
          amount,
          assetId,
          feeRate,
          sendAll,
          memo,
        });
        signedTx = created.signedTx;
        createdTx = created.createdTx;
        rawHex = created.rawHex;
        feeAmount = created.fee;
        sentAmount = created.sendAmount > 0 ? created.sendAmount : undefined;
      } else {
        // Bitcoin path: build addressee, create, sign
        const addressee: { address: string; satoshi: number } = { address, satoshi: amount };

        logger.log(LOG_TAG, 'Creating transaction...');
        createdTx = await network.createTransaction({
          addressees: [addressee],
          feeRate,
          sendAll,
          memo,
        });
        if (createdTx?.error) throw new GdkError(createdTx.error);
        feeAmount = createdTx.fee;
        const resolved = createdTx.addressees?.[0]?.satoshi || 0;
        sentAmount = resolved > 0 ? resolved : undefined;

        logger.log(LOG_TAG, 'Signing transaction...');
        const signed = (await network.signTransaction(createdTx, false)) as {
          transaction?: string;
          error?: string;
        } | null;
        signedTx = signed;
        rawHex = signed?.transaction;
        if (signed?.error) {
          throw new GdkError(signed.error);
        }
      }

      // 3. Broadcast transaction. The correction is registered from the `broadcast`
      // event this raises, not by hand — see handleBroadcast.
      logger.log(LOG_TAG, 'Broadcasting transaction...');
      const sent = sentAmount ?? amount;
      const result = await network.sendTransaction(signedTx, {
        kind: 'send',
        assetId,
        amount: sent,
        feeAmount,
        createdTx,
        rawHex,
      });

      const txId = result?.txhash || result?.txid;
      if (!txId) {
        throw new Error('Transaction broadcast succeeded but returned no txid');
      }
      logger.log(LOG_TAG, 'Transaction broadcast successful', { txId });

      // Ghost row: show the tx as "sending" immediately, without
      // waiting for GDK to index it and push a (sometimes delayed/dropped) event.
      this.addGhostSend({
        txHash: txId,
        assetId,
        amount: sent,
        address: destinationAddress,
        feeAmount,
        timestamp: Date.now(),
        fiatRateSnapshot,
      });

      this.saveTransactionMetadata({
        txHash: txId,
        asset,
        note: memo,
        snapshot: fiatRateSnapshot,
        receiveAddress: destinationAddress,
      });

      // Return the actual fee and resolved amount so callers (success/receipt
      // screens) can show the same authoritative values as the list's ghost row.
      return { txId, feeAmount, sentAmount };
    } catch (error) {
      logger.error(LOG_TAG, 'Send transaction failed', error);
      throw error;
    }
  }

  /**
   * Send L-USDt via SideSwap Taxi (payjoin) — the network fee is paid in L-USDt
   * instead of L-BTC.
   *
   * Builds a fee-subsidised transaction on the already-synced LWK wallet (via the
   * native payjoin binding), broadcasts the raw tx via LWK/Electrum (GDK cannot
   * broadcast a foreign raw tx), and returns the txid plus the USDt fee charged.
   */
  async sendTaxiTransaction(
    params: TaxiSendRequest,
  ): Promise<{ txId: string; assetFee: number; networkFee: number; sentAmount: number }> {
    const {
      address,
      amount,
      assetId,
      sendAll = false,
      memo,
      fiatRateSnapshot,
      destinationAddress = address,
      approvedFee,
    } = params;

    const asset = this.assets.get(assetId);
    if (!asset) {
      throw new Error(`Unknown asset: ${assetId}`);
    }
    if (!asset.isUsdtLiquid()) {
      throw new Error('Taxi is only supported for L-USDT sends');
    }
    const walletId = this.walletId;
    if (!walletId) {
      throw new Error('Taxi send without an active wallet');
    }

    logger.log(LOG_TAG, 'Starting taxi (payjoin) transaction', {
      amount,
      assetId,
      sendAll,
    });

    try {
      const { txHex, assetFee, networkFee, blindingData } =
        await sideswapPayjoinService.createTaxiTransaction({
          amount,
          address,
          sendAll,
          approvedFee,
          walletId,
        });

      logger.log(LOG_TAG, 'Broadcasting taxi transaction...');
      const txId = await lwkService.broadcastTransaction(txHex);
      logger.log(LOG_TAG, 'Taxi transaction broadcast successful', { txId, assetFee });

      // A send-all build deducts the USDt fee from the (only) recipient output, so the
      // recipient receives amount − assetFee; a normal send pays the fee on top.
      const sentAmount = sendAll ? Math.max(0, amount - assetFee) : amount;

      // Ghost row: show the tx as "sending" immediately. Taxi broadcasts via
      // LWK/Electrum (not GDK), so the tx isn't in the immediate GDK-backed fetch;
      // without this the taxi send has no instant pending row (unlike normal sends).
      // The fee is charged in L-USDt (feeInAsset) — matches the success receipt.
      // GDK stays unaware of the tx until its Electrum notices it, so the correction
      // runs on the outflow branch: the spent inputs are still in GDK's UTXO set.
      const broadcastAt = Date.now();
      this.addGhostSend({
        txHash: txId,
        assetId,
        amount: sentAmount,
        address: destinationAddress,
        feeAmount: assetFee,
        feeInAsset: true,
        timestamp: broadcastAt,
        fiatRateSnapshot,
      });
      this.trackPendingSpend({
        txHash: txId,
        assetId,
        timestamp: broadcastAt,
        ...this.buildPendingSpendData({
          asset,
          amount: sentAmount,
          feeAmount: assetFee,
          feeInAsset: true,
          rawHex: txHex,
        }),
      });

      this.saveTransactionMetadata({
        txHash: txId,
        asset,
        note: memo,
        snapshot: fiatRateSnapshot,
        receiveAddress: destinationAddress,
        assetFee: assetFee.toString(),
        blindingData,
      });

      // Explicit here only: Taxi broadcasts through LWK, so it raises no `broadcast`
      // event and handleBroadcast never runs for it.
      this.refreshAfterBroadcast();

      return { txId, assetFee, networkFee, sentAmount };
    } catch (error) {
      logger.error(LOG_TAG, 'Taxi transaction failed', error);
      throw error;
    }
  }

  /**
   * The swap provider broadcasts the L-BTC lockup itself, so nothing else persists the
   * send-time snapshot or user note — without this both are lost on restart.
   */
  saveLightningSendFiatSnapshot(
    executedOrder: Pick<SwapOrder, 'txHash'>,
    snapshot?: FiatRateSnapshot,
    note?: string,
  ): void {
    const metadata = buildLightningSendMetadata(executedOrder, snapshot, note);
    if (metadata) this.saveTransactionMetadata(metadata);
  }

  /**
   * Save transaction metadata after broadcast (fire-and-forget)
   *
   * Non-blocking — errors are logged but don't affect the send flow.
   */
  private saveTransactionMetadata(params: SendMetadataParams): void {
    if (!this.walletId) return;

    const {
      txHash,
      asset,
      note,
      snapshot,
      txType = TransactionMetadataType.SEND,
      receiveAddress,
      assetFee,
      blindingData,
    } = params;

    transactionMetadataStorage
      .save({
        txHash,
        walletId: this.walletId,
        assetId: asset.id,
        network: asset.isLiquidNetwork() ? 'liquid' : 'bitcoin',
        txType,
        receiveAddress,
        fiatRateAtExecution: snapshot?.rate.toString(),
        currencyAtExecution: snapshot?.currency,
        note,
        assetFee,
        blindingData,
      })
      .catch(error => {
        logger.error(LOG_TAG, 'Failed to save tx metadata', error);
      });
  }

  /**
   * Find a Bitcoin transaction by its hash in the cached BTC transactions.
   *
   * BTC-only because RBF (the sole caller) is a Bitcoin-only feature (BIP 125);
   * Liquid does not support RBF.
   */
  getBitcoinTransactionByHash(txHash: string): GdkTransaction | null {
    const btcTxns = this.transactions.get(AssetId.BTC) ?? [];
    return btcTxns.find(tx => tx.txhash === txHash) ?? null;
  }

  /**
   * Send a Replace-By-Fee (RBF) transaction
   *
   * Creates, signs, and broadcasts a replacement transaction with a higher fee.
   * Updates transaction metadata in the database to reflect the new txHash.
   *
   * @param params.txHash - Hash of the original pending transaction to replace
   * @param params.feeRate - New fee rate in Sat/vB (must be higher than original)
   * @returns The new transaction hash
   */
  async sendRbfTransaction(params: {
    txHash: string;
    feeRate: number;
  }): Promise<{ newTxHash: string }> {
    const { txHash, feeRate } = params;

    if (!this.bitcoinNetwork) {
      throw new GdkError(NETWORK_NOT_INITIALIZED);
    }

    // 1. Find original transaction
    const originalTx = this.getBitcoinTransactionByHash(txHash);
    if (!originalTx) {
      throw new Error('Original transaction not found');
    }

    if (!originalTx.can_rbf) {
      throw new Error('Transaction does not support RBF');
    }

    if (originalTx.block_height && originalTx.block_height > 0) {
      throw new Error('Transaction is already confirmed');
    }

    logger.log(LOG_TAG, `Starting RBF: txHash=${txHash}, newFeeRate=${feeRate} Sat/vB`);

    try {
      // 2. Create replacement transaction
      logger.log(LOG_TAG, 'Creating RBF transaction...');
      const createdTx = await this.bitcoinNetwork.createRbfTransaction({
        previousTransaction: originalTx,
        feeRate,
      });

      if (createdTx?.error) {
        throw new GdkError(createdTx.error);
      }

      // 3. Sign transaction
      logger.log(LOG_TAG, 'Signing RBF transaction...');
      const signedTx = (await this.bitcoinNetwork.signTransaction(createdTx, false)) as {
        error?: string;
      } | null;

      if (signedTx?.error) {
        throw new GdkError(signedTx.error);
      }

      // 4. Broadcast replacement. It costs only the extra fee — the original spend is
      // already reflected in the balance — so it registers as a replacement, and
      // handleBroadcast turns that into a −feeDelta correction with no row.
      logger.log(LOG_TAG, 'Broadcasting RBF transaction...');
      const result = await this.bitcoinNetwork.sendTransaction(signedTx, {
        kind: 'replacement',
        assetId: AssetId.BTC,
        feeDelta: Math.max(0, (createdTx.fee ?? 0) - (originalTx.fee ?? 0)),
        createdTx,
      });

      const newTxHash = result?.txhash || result?.txid;
      if (!newTxHash) {
        throw new Error('Broadcast succeeded but no transaction hash returned');
      }
      logger.log(LOG_TAG, `RBF broadcast successful: ${txHash} → ${newTxHash}`);

      // The replaced hash will never appear in GDK's list, so nothing would ever retire
      // its row or its correction on their own.
      //
      // The original is invariably settled by now: RBF only becomes available once GDK
      // lists the tx, and GDK lists it and credits its change in the same sync pass, so
      // the state where an unsettled original still holds a credit is not reachable.
      this.forgetSpend(txHash);

      // 5. Update metadata in DB (fire-and-forget)
      if (this.walletId) {
        transactionMetadataStorage
          .updateTxHash(txHash, newTxHash, this.walletId)
          .catch((error: unknown) => {
            logger.error(LOG_TAG, 'Failed to update tx metadata for RBF', error);
          });
        pendingTxFirstSeenStorage
          .replaceTxHash(this.walletId, txHash, newTxHash)
          .catch((error: unknown) => {
            logger.error(LOG_TAG, 'Failed to carry the first-seen time over to the RBF tx', error);
          });
      }

      return { newTxHash };
    } catch (error) {
      logger.error(LOG_TAG, 'RBF transaction failed', error);
      throw error;
    }
  }

  /**
   * Estimate transaction fee
   *
   * Creates a transaction without broadcasting to get accurate fee estimate.
   *
   * @param params - Transaction parameters
   * @returns Fee estimate in satoshi
   */
  async estimateFee(params: {
    address: string;
    amount: number;
    assetId: AssetId;
    feeRate: number;
    sendAll?: boolean;
  }): Promise<{ fee: number; vsize: number; sendAmount: number }> {
    const { address, amount, assetId, feeRate, sendAll = false } = params;

    const asset = this.assets.get(assetId);
    if (!asset) {
      throw new Error(`Unknown asset: ${assetId}`);
    }
    const isLiquid = asset.isLiquidNetwork();
    const network = isLiquid ? this.liquidNetwork : this.bitcoinNetwork;

    if (!network) {
      throw new GdkError(`Network not initialized for asset ${assetId}`);
    }

    const addressee: { address: string; satoshi: number; asset_id?: string } = {
      address,
      satoshi: amount,
    };

    if (isLiquid) {
      addressee.asset_id = asset.toLiquidId();
    }

    const createdTx = await withFeeEstimateTimeout(
      network.createTransaction({
        addressees: [addressee],
        feeRate,
        sendAll,
      }),
    );

    return {
      fee: createdTx?.fee || 0,
      vsize: createdTx?.transaction_vsize || 0,
      // GDK-resolved recipient amount — for a greedy sweep this is the actual
      // swept value (spends one subaccount, unlike the aggregated balance).
      sendAmount: createdTx?.addressees?.[0]?.satoshi || 0,
    };
  }
}

// Export singleton instance
export const walletService = new WalletService();
