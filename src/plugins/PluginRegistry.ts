import { secureStorage } from '../services/storage/SecureStorageService';
import { logger } from '../utils/logger';
import type React from 'react';
import { TABLES, SQL_IDENTIFIER } from '../services/database/schema';
import { type AquaPlugin, type AquaPluginContext, type PluginHostContext } from './PluginContext';

const LOG_TAG = 'PluginRegistry';

export interface PluginMarketplaceTileConfig {
  pluginId: string;
  tile: NonNullable<AquaPlugin['tile']>;
  routeKey: string;
  isEnabled: boolean;
}

export interface PluginScreenRegistration {
  pluginId: string;
  routeKey: string;
  component: React.ComponentType;
}

/**
 * Central registry for all AQUA plugins.
 *
 * A plugin may declare its own namespaced SQLite tables (`database.tables`); the
 * registry validates them (`plugin_{id}_` prefix, no cross-plugin or core
 * collision), exposes their DDL to `DatabaseService.applyPluginSchema()`, and
 * hands each plugin a `context.database` scoped to only its declared tables.
 *
 * **Ordering requirement:** `configure()` must be called before `initializeAll()`.
 * Both are called by `AppService.initialize()` — plugins do not need to call
 * either method directly.
 */
export class PluginRegistry {
  private readonly plugins: AquaPlugin[] = [];
  private contextFactory: (() => PluginHostContext) | null = null;
  private readonly coreTableNames = new Set<string>(Object.values(TABLES));
  private readonly registeredTableNames = new Set<string>();

  configure(factory: () => PluginHostContext): void {
    this.contextFactory = factory;
  }

  register(plugin: AquaPlugin): void {
    if (!/^[a-z0-9]+$/.test(plugin.id) || plugin.id === 'app') {
      throw new Error(
        `[PluginRegistry] Plugin id '${plugin.id}' must match [a-z0-9]+ (lowercase alphanumeric) and must not be the reserved core id 'app'.`,
      );
    }
    if (this.plugins.some(p => p.id === plugin.id)) {
      if (__DEV__) {
        logger.warn(
          LOG_TAG,
          `Plugin '${plugin.id}' is already registered — ignoring (likely Fast Refresh re-running registry.ts).`,
        );
        return;
      }
      throw new Error(`[PluginRegistry] Plugin '${plugin.id}' is already registered.`);
    }

    this.validateSchema(plugin);
    this.plugins.push(plugin);
    plugin.database?.tables.forEach(t => this.registeredTableNames.add(t.name));
    logger.log(LOG_TAG, `Registered plugin '${plugin.id}' v${plugin.version}`);
  }

  async initializeAll(): Promise<void> {
    const context = this.requireContext();
    for (const plugin of this.plugins) {
      try {
        await plugin.onInitialize?.(this.scopeContext(plugin, context));
        logger.log(LOG_TAG, `Initialized '${plugin.id}'`);
      } catch (error) {
        logger.error(LOG_TAG, `Failed to initialize '${plugin.id}'`, error);
      }
    }
  }

  async notifyWalletChange(walletId: string | null): Promise<void> {
    if (!this.contextFactory) return;
    const context = this.requireContext();
    for (const plugin of this.plugins) {
      try {
        await plugin.onWalletChange?.(walletId, this.scopeContext(plugin, context));
      } catch (error) {
        logger.error(LOG_TAG, `Wallet change failed for '${plugin.id}'`, error);
      }
    }
  }

  async notifyWalletDelete(walletId: string): Promise<void> {
    if (!this.contextFactory) return;
    const context = this.requireContext();
    for (const plugin of this.plugins)
      await plugin.onWalletDelete?.(walletId, this.scopeContext(plugin, context));
  }

  getMarketplaceTiles(): PluginMarketplaceTileConfig[] {
    return this.plugins
      .filter(p => p.tile !== undefined && p.screen !== undefined)
      .map(p => ({
        pluginId: p.id,
        tile: p.tile!,
        routeKey: p.screen!.routeKey,
        isEnabled:
          typeof p.tile!.enabled === 'function' ? p.tile!.enabled() : p.tile!.enabled ?? true,
      }));
  }

  getScreenRegistrations(): PluginScreenRegistration[] {
    return this.plugins
      .filter(p => p.screen !== undefined)
      .map(p => ({ pluginId: p.id, routeKey: p.screen!.routeKey, component: p.screen!.component }));
  }

  getAllPluginCreateStatements(): string[] {
    return this.plugins.flatMap(
      p => p.database?.tables.flatMap(t => [...t.createStatements]) ?? [],
    );
  }

  getAllPluginTableNames(): string[] {
    return this.plugins.flatMap(p => p.database?.tables.map(t => t.name) ?? []);
  }

  private validateSchema(plugin: AquaPlugin): void {
    if (!plugin.database) return;
    for (const table of plugin.database.tables) {
      if (this.registeredTableNames.has(table.name)) {
        throw new Error(
          `[PluginRegistry] Plugin '${plugin.id}': table '${table.name}' is already registered by another plugin.`,
        );
      }
      if (!table.name.startsWith(`plugin_${plugin.id}_`)) {
        throw new Error(
          `[PluginRegistry] Plugin '${plugin.id}': table '${table.name}' must be prefixed 'plugin_${plugin.id}_'.`,
        );
      }
      // The name is raw-interpolated into SQL by the plugin DB API, so it must be
      // a bare identifier (see SQL_IDENTIFIER) — defence-in-depth beyond the prefix.
      if (!SQL_IDENTIFIER.test(table.name)) {
        throw new Error(
          `[PluginRegistry] Plugin '${plugin.id}': table '${table.name}' is not a valid SQL identifier.`,
        );
      }
      if (this.coreTableNames.has(table.name)) {
        throw new Error(
          `[PluginRegistry] Plugin '${plugin.id}': table '${table.name}' conflicts with a core table.`,
        );
      }
    }
  }

  /**
   * Wrap `context.database` so the plugin can only touch tables it declared —
   * any other `table` argument throws "access denied".
   */
  private scopeContext(plugin: AquaPlugin, context: PluginHostContext): AquaPluginContext {
    const allowed = new Set(plugin.database?.tables.map(t => t.name) ?? []);
    const guard = (table: string) => {
      if (!allowed.has(table)) {
        throw new Error(
          `[PluginRegistry] Plugin '${plugin.id}': access denied for table '${table}'.`,
        );
      }
    };
    const db = context.database;
    return {
      ...context,
      secureStorage: secureStorage.forPlugin(plugin.id),
      database: {
        select: (table, options) => {
          guard(table);
          return db.select(table, options);
        },
        upsert: (table, cols, keyColumns) => {
          guard(table);
          return db.upsert(table, cols, keyColumns);
        },
        remove: (table, where) => {
          guard(table);
          return db.remove(table, where);
        },
        observe: (table, transform, options) => {
          guard(table);
          return db.observe(table, transform, options);
        },
      },
    };
  }

  private requireContext(): PluginHostContext {
    if (!this.contextFactory) {
      throw new Error('[PluginRegistry] configure() must be called before using the registry.');
    }
    return this.contextFactory();
  }
}

export const pluginRegistry = new PluginRegistry();
