import type React from 'react';
import type { SqlParam, SqlRow } from '../services/database/DatabaseService';
import type { Subscribable, SubscribableListener } from '../services/database/emitter';
import type { TranslationKey } from '../i18n';
import type { MarketplaceTileColor } from '../components/Tile/marketplaceGradients';

export type { MarketplaceTileColor, SqlParam, Subscribable, SubscribableListener };

/**
 * UI tile shown in the AQUA Marketplace tab.
 * A plugin must declare both a `tile` and a `screen` to appear in the Marketplace.
 */
export interface AquaPluginTile {
  /** Primary label shown on the tile — a plugin's own name, so it is not translated. */
  title: string;
  /** Translation key for the secondary label shown below the title. */
  subtitleKey: TranslationKey;
  /** Glyph drawn at 24×24 on a featured tile and 18×18 in the list, in the `color` it receives. */
  icon: React.ComponentType<{ size: number; color?: string }>;
  /** The tile's brand color (or DS tile); tiles without one get a neutral gray. */
  color?: MarketplaceTileColor;
  /**
   * Controls whether the tile is tappable and navigates to the plugin screen.
   * A function is evaluated at render time so you can gate on a feature flag.
   * Defaults to `true` when omitted.
   */
  enabled?: boolean | (() => boolean);
}

/**
 * The screen the plugin contributes to the app's navigation stack.
 * A plugin must declare both a `tile` and a `screen` to appear in the Marketplace.
 */
export interface AquaPluginScreen {
  /**
   * Navigation route key for this screen.
   * Must match an entry in `PluginRouteParams` in `src/navigation/types.ts`.
   * Convention: `/plugin/{pluginId}Screen`.
   * Use `as const satisfies keyof PluginRouteParams` to get a compile error if
   * the key is missing from the type block.
   */
  routeKey: string;
  /** React component rendered when the user navigates to this screen. */
  component: React.ComponentType;
}

/**
 * A SQLite table owned by a plugin. Declared in the plugin manifest; the
 * registry validates the name (`plugin_{id}_…` prefix, no cross-plugin/core
 * collisions) and `DatabaseService.applyPluginSchema()` runs `createStatements`
 * on every init (idempotent).
 */
export interface PluginTableSpec {
  /** Table name. MUST be `plugin_{pluginId}_…` (registry-enforced). */
  name: string;
  /**
   * Ordered, idempotent DDL for this table (`CREATE TABLE IF NOT EXISTS` +
   * `CREATE INDEX IF NOT EXISTS …`). Applied on every DatabaseService init.
   *
   * Contract for `upsert()`: the table must declare `created_at` and
   * `updated_at` INTEGER columns, and a UNIQUE constraint/index over every key
   * set passed as `keyColumns` (the `ON CONFLICT` target must match one).
   */
  createStatements: readonly string[];
}

/** Persistent storage a plugin declares: one or more namespaced SQLite tables. */
export interface AquaPluginDatabase {
  /** Tables owned by this plugin. Each name must be `plugin_{id}_`-prefixed. */
  tables: PluginTableSpec[];
}

/**
 * The main interface every plugin must implement.
 *
 * A plugin persists its own state in namespaced SQLite tables it declares via
 * `database`; it receives a scoped {@link PluginDatabaseAPI} on the context.
 */
export interface AquaPlugin {
  /**
   * Unique identifier for this plugin.
   * Used as the key in route conventions (`/plugin/{id}Screen`).
   * Must be lowercase alphanumeric (`[a-z0-9]+`).
   */
  readonly id: string;
  /** Human-readable plugin name. */
  readonly name: string;
  /** Semver string (e.g. `'1.0.0'`). */
  readonly version: string;

  /** Declare a Marketplace tile. Requires `screen` to be set as well. */
  tile?: AquaPluginTile;
  /** Declare a navigation screen. Required if `tile` is set. */
  screen?: AquaPluginScreen;
  /** Declare persistent storage: namespaced SQLite tables owned by this plugin. */
  database?: AquaPluginDatabase;

  /**
   * Called once when the app finishes initialising (after GDK connects and the
   * wallet loads). The `context` parameter is the plugin's entry point to all
   * AQUA APIs — store a reference to it; do not import core services directly.
   *
   * `onInitialize` may be `async`. Errors are caught and logged; they will not
   * crash the app, but the plugin will be in an uninitialised state.
   */
  onInitialize?(context: AquaPluginContext): Promise<void> | void;

  /**
   * Called whenever the active wallet changes (e.g. the user switches wallets).
   * @param walletId - BIP32 fingerprint of the new wallet, or `null` if no
   *   wallet is active (e.g. all wallets deleted).
   * @param context - Current plugin context, scoped to the new wallet.
   */
  onWalletChange?(walletId: string | null, context: AquaPluginContext): Promise<void> | void;

  /** Stop and await wallet work before core purges its records; failure leaves deletion retryable. */
  onWalletDelete?(walletId: string, context: AquaPluginContext): Promise<void> | void;
}

// ── Context sub-types ──────────────────────────────────────────────────────────

/** Identifying information for the currently active AQUA wallet. */
export interface PluginWalletInfo {
  /** BIP32 fingerprint — 8-character lowercase hex string. */
  id: string;
}

/**
 * Read-only access to the active wallet.
 *
 * Use `getCurrent()` for a one-time snapshot and `subscribe()` for reactive
 * updates when the user switches wallets.
 */
export interface PluginWalletAPI {
  /** Returns the active wallet, or `null` if no wallet is loaded. */
  getCurrent(): PluginWalletInfo | null;
  /**
   * Subscribes to wallet changes.
   * The listener fires immediately with the current value and again on every
   * subsequent wallet switch.
   * @returns An unsubscribe function — call it in your cleanup logic.
   */
  subscribe(listener: (wallet: PluginWalletInfo | null) => void): () => void;
}

/** A decoded BOLT-11 Lightning invoice. */
export interface PluginLightningInvoice {
  /** Raw payment request string passed to the decode call. */
  payreq: string;
  /**
   * Invoice amount in satoshis, or `null` for zero-amount invoices.
   * Zero-amount invoices cannot be paid via `payLightningInvoice`.
   */
  amount: number | null;
  /** Optional memo attached to the invoice, or `null` if absent. */
  description: string | null;
  /** Unix timestamp (seconds) when the invoice expires, or `null` if unknown. */
  expiresAt: number | null;
}

/** Fee estimate for paying a Lightning invoice via L-BTC → Lightning swap. */
export interface PluginSwapQuote {
  /**
   * Total satoshis the user must have in their L-BTC wallet to complete the
   * payment (invoice amount + all fees).
   */
  totalCost: number;
  /** Combined network and service fees in satoshis. */
  fees: number;
}

/** Outcome of a `payLightningInvoice` call. */
export type PluginPaymentStatus = 'success' | 'failed' | 'cancelled';

/** Result returned by {@link PluginPaymentsAPI.payLightningInvoice}. */
export interface PluginPaymentResult {
  status: PluginPaymentStatus;
  /** Human-readable error message, present only when `status === 'failed'`. */
  errorMessage?: string;
  /** False only when no broadcast was attempted; omitted means dispatch is uncertain. */
  dispatched?: boolean;
  failureReason?: 'priceChanged' | 'newInvoiceRequired';
  /** Reuse only after a result explicitly reports dispatched: false. */
  retrySwapId?: string;
}

/**
 * Lightning payment APIs.
 *
 * The intended flow is:
 * 1. `decodeLightningInvoice(payreq)` — show decoded details to the user.
 * 2. `getSwapQuote(payreq)` — show fee estimate for confirmation.
 * 3. `payLightningInvoice(payreq, confirmedAmount, confirmedTotal)` — execute after user confirms.
 *
 * `confirmedAmount` is a required safety parameter — the registry will abort the
 * payment if it does not exactly match the decoded invoice amount. This prevents
 * a plugin from silently paying a different amount than it showed to the user.
 */
export interface PluginPaymentsAPI {
  /**
   * Decodes a BOLT-11 Lightning invoice without moving any funds.
   * Safe to call without user confirmation.
   * @returns Parsed invoice, or `null` if the string is invalid.
   */
  decodeLightningInvoice(payreq: string): PluginLightningInvoice | null;

  /**
   * Fetches a real-time fee estimate for paying the invoice via L-BTC → Lightning swap.
   * Does not move funds. Pass a saved `retrySwapId` to estimate the existing lockup.
   * @throws PluginPaymentQuoteError with a typed reason and optional localized cause.
   */
  getSwapQuote(payreq: string, retrySwapId?: string): Promise<PluginSwapQuote>;

  /**
   * Executes the L-BTC → Lightning submarine swap to pay the invoice.
   *
   * **`confirmedAmount` must equal the decoded invoice amount.** If the values
   * differ the call returns `{ status: 'failed' }` immediately without touching
   * funds. Always derive `confirmedAmount` from `decodeLightningInvoice` and
   * confirm it with the user before calling this method.
   *
   * @param payreq - The BOLT-11 payment request.
   * @param confirmedAmount - Satoshi invoice amount the user has confirmed paying.
   * @param confirmedTotal - Maximum total debit, including swap and network fees.
   * Execution refuses to sign or broadcast a lockup exceeding this total.
   * @param retrySwapId - A durable reference from a prior `dispatched: false` result.
   * Persist it with the order and pass it to both estimation and execution.
   * Never retry an uncertain dispatch. `newInvoiceRequired` requires cancelling
   * the unpaid provider order and obtaining a fresh invoice instead.
   */
  payLightningInvoice(
    payreq: string,
    confirmedAmount: number,
    confirmedTotal: number,
    retrySwapId?: string,
  ): Promise<PluginPaymentResult>;
}

/** Read-only access to wallet balances. */
export interface PluginBalancesAPI {
  /**
   * Returns the current L-BTC balance in satoshis.
   * Returns `0` if the wallet is not loaded or the balance is unavailable.
   */
  getLbtcBalance(): number;
}

/**
 * Locale-aware formatting utilities.
 *
 * All methods respect the user's current display preferences (BTC/sats/bits unit,
 * reference currency, locale).
 */
export interface PluginFormatAPI {
  /**
   * Formats a satoshi amount according to the user's display unit (BTC / sats / bits).
   * @param satoshis - Amount in satoshis.
   * @returns Formatted string, e.g. `"0.001 BTC"` or `"100,000 sats"`.
   */
  cryptoSats(satoshis: number): string;

  /**
   * Formats a fiat amount according to the user's reference currency.
   * @param amount - Fiat amount (e.g. USD cents or full dollars depending on currency).
   * @returns Formatted string, e.g. `"$1,234.56"`.
   */
  fiat(amount: number): string;

  /**
   * Converts satoshis to fiat using the current exchange rate.
   * @returns Fiat amount, or `null` if the exchange rate is unavailable.
   *   Always handle the `null` case — the rate may be stale or not yet loaded.
   */
  satoshisToFiat(satoshis: number): number | null;
}

/** App lifecycle events available to plugins. */
export interface PluginEventsAPI {
  /**
   * Fires whenever the app returns to the foreground (from background or lock screen).
   * Useful for refreshing stale data.
   * @param handler - Called with no arguments on each foreground transition.
   * @returns An unsubscribe function.
   */
  onAppForeground(handler: () => void): () => void;
}

/**
 * Options for a plugin read/delete. Structured (not raw SQL) so a plugin cannot
 * express cross-table access: equality filters combined with AND, an optional sort,
 * and an optional row limit. Column names must be identifiers; values are always
 * parameterized.
 */
export interface PluginQueryOptions {
  /** `col = ?` filters, combined with AND. */
  where?: Record<string, SqlParam>;
  /** Sort by a single column. */
  orderBy?: { column: string; direction: 'ASC' | 'DESC' };
  /** Maximum number of rows to return. */
  limit?: number;
}

/**
 * Scoped SQLite access for a plugin. Each method takes the target `table` as its
 * first argument; the registry scopes every call to the plugin's declared tables
 * (throws on any other name), and each statement BAKES its `FROM`/`INTO`/`DELETE
 * FROM` from that scoped name. There is no raw-SQL surface — reads/deletes are
 * built from structured {@link PluginQueryOptions} — so a plugin can only ever
 * touch its own tables.
 */
export interface PluginDatabaseAPI {
  /** Read rows from one of the plugin's tables (equality filters, sort, limit). */
  select(table: string, options?: PluginQueryOptions): Promise<SqlRow[]>;

  /**
   * Insert-or-update one row in `table`, keyed by `keyColumns`. Preserves
   * `created_at` and any column not provided (atomic `INSERT … ON CONFLICT DO UPDATE`).
   *
   * Every key column must be present in `cols`, and the table must have a
   * UNIQUE constraint/index over `keyColumns` (see `PluginTableSpec`).
   */
  upsert(
    table: string,
    cols: Record<string, SqlParam>,
    keyColumns: readonly string[],
  ): Promise<void>;

  /** Delete rows from one of the plugin's tables matching the equality filters (must be non-empty). */
  remove(table: string, where: Record<string, SqlParam>): Promise<void>;

  /**
   * Reactive read over `table` (re-runs on every write to it). `transform` maps
   * the rows to the emitted value.
   */
  observe<T>(
    table: string,
    transform: (rows: SqlRow[]) => T,
    options?: PluginQueryOptions,
  ): Subscribable<T>;
}

/**
 * The full API surface available to a plugin.
 *
 * Injected as the argument to {@link AquaPlugin.onInitialize}. Store a reference
 * in your plugin's internal service; do not import AQUA core services directly.
 */
export interface AquaPluginContext {
  /** Read the active wallet and subscribe to wallet changes. */
  wallet: PluginWalletAPI;
  /** Decode, quote, and pay Lightning invoices via L-BTC → Lightning swap. */
  payments: PluginPaymentsAPI;
  /** Read wallet balances. */
  balances: PluginBalancesAPI;
  /** Format amounts for display using the user's locale and preferences. */
  format: PluginFormatAPI;
  /** Subscribe to app lifecycle events. */
  events: PluginEventsAPI;
  /** Scoped SQLite access to the plugin's own declared tables. */
  database: PluginDatabaseAPI;
  secureStorage: PluginSecureStorageAPI;
}

/** Keys are isolated by plugin and wallet; AQUA removes them when the wallet is deleted. */
export interface PluginSecureStorageAPI {
  get(walletId: string, key: string): Promise<string | null>;
  save(walletId: string, key: string, value: string): Promise<void>;
  delete(walletId: string, key: string): Promise<void>;
}

export type PluginHostContext = Omit<AquaPluginContext, 'secureStorage'>;
