import { PluginRegistry } from '../../src/plugins/PluginRegistry';
import type { AquaPlugin, AquaPluginContext } from '../../src/plugins/PluginContext';
import { SMS4SATS_TABLE, SMS4SATS_CREATE_STATEMENTS } from '../../src/plugins/sms4sats/schema';

const makePlugin = (id: string, table: string): AquaPlugin => ({
  id,
  name: id,
  version: '1.0.0',
  database: {
    tables: [
      {
        name: table,
        createStatements: [`CREATE TABLE IF NOT EXISTS ${table} (id INTEGER PRIMARY KEY)`],
      },
    ],
  },
});

/** Minimal context whose `database` methods are jest mocks (only field the tests touch). */
const makeContext = (): AquaPluginContext =>
  ({
    database: {
      select: jest.fn().mockResolvedValue([]),
      upsert: jest.fn().mockResolvedValue(undefined),
      remove: jest.fn().mockResolvedValue(undefined),
      observe: jest.fn(),
    },
  } as unknown as AquaPluginContext);

describe('plugin persistence', () => {
  describe('sms4sats schema', () => {
    it('declares a plugin_-prefixed table with a UNIQUE order_id index', () => {
      expect(SMS4SATS_TABLE).toBe('plugin_sms4sats_v2_orders');
      expect(SMS4SATS_CREATE_STATEMENTS[0]).toMatch(
        /CREATE TABLE IF NOT EXISTS plugin_sms4sats_v2_orders/,
      );
      expect(SMS4SATS_CREATE_STATEMENTS[0]).toMatch(/order_id TEXT NOT NULL UNIQUE/);
    });
  });

  describe('PluginRegistry schema handling', () => {
    it("collects a plugin's declared table names and DDL", () => {
      const registry = new PluginRegistry();
      registry.register(makePlugin('foo', 'plugin_foo_items'));
      expect(registry.getAllPluginTableNames()).toEqual(['plugin_foo_items']);
      expect(registry.getAllPluginCreateStatements()).toHaveLength(1);
    });

    it('rejects a table not prefixed plugin_{id}_', () => {
      const registry = new PluginRegistry();
      expect(() => registry.register(makePlugin('foo', 'items'))).toThrow(/must be prefixed/);
    });

    it('rejects a core table name (the prefix guard blocks it first)', () => {
      // The dedicated core-table guard in validateSchema is defence-in-depth:
      // no core table is plugin_-prefixed, so the prefix check always fires
      // first. Pin the behavior (core names are unclaimable) via that guard.
      const registry = new PluginRegistry();
      expect(() => registry.register(makePlugin('appsettings', 'app_settings'))).toThrow(
        /must be prefixed/,
      );
    });

    it('rejects an invalid plugin id', () => {
      const registry = new PluginRegistry();
      expect(() => registry.register(makePlugin('Foo', 'plugin_foo_items'))).toThrow(
        /lowercase alphanumeric/,
      );
    });

    it('rejects a table name that is not a bare SQL identifier', () => {
      const registry = new PluginRegistry();
      expect(() =>
        registry.register(makePlugin('foo', 'plugin_foo_x"); DROP TABLE app_settings;--')),
      ).toThrow(/valid SQL identifier/);
    });
  });

  describe('PluginRegistry access control & lifecycle', () => {
    it('scopes a plugin to its own tables, denying core and foreign-plugin tables', async () => {
      const registry = new PluginRegistry();
      registry.configure(() => makeContext());
      let scoped: AquaPluginContext | undefined;
      registry.register({
        ...makePlugin('foo', 'plugin_foo_items'),
        onInitialize: c => {
          scoped = c;
        },
      });
      await registry.initializeAll();

      expect(scoped).toBeDefined();
      // Own table is allowed and delegates to the real db method.
      await expect(scoped!.database.select('plugin_foo_items')).resolves.toEqual([]);
      // A core table and another plugin's table are both denied (guard throws synchronously).
      expect(() => scoped!.database.select('swap_orders')).toThrow(/access denied/);
      expect(() => scoped!.database.upsert('plugin_bar_orders', {}, [])).toThrow(/access denied/);
    });

    it('swallows one plugin onInitialize error without aborting the rest', async () => {
      const registry = new PluginRegistry();
      registry.configure(() => makeContext());
      let secondRan = false;
      registry.register({
        ...makePlugin('foo', 'plugin_foo_items'),
        onInitialize: () => {
          throw new Error('boom');
        },
      });
      registry.register({
        ...makePlugin('bar', 'plugin_bar_items'),
        onInitialize: () => {
          secondRan = true;
        },
      });

      await expect(registry.initializeAll()).resolves.toBeUndefined();
      expect(secondRan).toBe(true);
    });
  });
});

describe('plugin secure cleanup before wallet deletion', () => {
  it('awaits cleanup with a scoped context and propagates failure so deletion can be retried', async () => {
    const registry = new PluginRegistry();
    const context = makeContext();
    registry.configure(() => context);
    const removed: string[] = [];
    let fail = true;
    registry.register({
      ...makePlugin('sms4sats', SMS4SATS_TABLE),
      onWalletDelete: async (id, scoped) => {
        expect(() => scoped.database.select('plugin_other_orders')).toThrow();
        if (fail) throw new Error('secure cleanup unavailable');
        removed.push(id);
      },
    });
    await expect(registry.notifyWalletDelete('wallet-a')).rejects.toThrow(
      'secure cleanup unavailable',
    );
    expect(removed).toEqual([]);
    fail = false;
    await registry.notifyWalletDelete('wallet-a');
    expect(removed).toEqual(['wallet-a']);
  });
});
