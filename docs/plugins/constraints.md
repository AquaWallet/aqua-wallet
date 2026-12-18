# Constraints

These rules are enforced either by the registry at runtime (`register()` throws) or by ESLint at compile time. Violations will block registration or fail CI.

---

## Plugin ID

The plugin `id` must match `[a-z0-9]+` (lowercase alphanumeric, no hyphens or underscores).
`app` is reserved for core storage. Enforced at `register()` time.

```ts
// ✅ correct
id: 'myplugin'
id: 'devtools'

// ❌ throws at register() time
id: 'my-plugin'
id: 'my_plugin'
id: 'MyPlugin'
```

The `id` is used as the prefix for all table names (`plugin_{id}_`) and as the key in route naming conventions — so it must be stable once the plugin is shipped.

---

## Table naming

All WatermelonDB tables declared by a plugin **must** be prefixed `plugin_{id}_`.

```ts
// ✅ correct
{ name: 'plugin_myplugin_orders', columns: [...] }

// ❌ throws at register() time
{ name: 'orders', columns: [...] }
{ name: 'my_plugin_orders', columns: [...] }
```

Additional enforcement at `register()` time:
- Table names must not collide with AQUA core tables (`app_settings`, `wallet_settings`, `swap_orders`, `transaction_metadata`).
- Table names must not collide with tables declared by other plugins.
- Column names within a table must be unique.
- Migration steps must only reference tables declared in `database.tables` of the same plugin.

### Database access control

`context.database.getCollection()` is scoped to the plugin's declared tables at runtime. Calling it with any other table name throws immediately — including tables owned by other plugins or core tables.

```ts
// ✅ allowed — declared in database.tables
context.database.getCollection('plugin_myplugin_orders');

// ❌ throws at runtime — not owned by this plugin
context.database.getCollection('plugin_other_data');
context.database.getCollection('app_settings');
```

A plugin with no `database` declaration cannot call `getCollection` at all.

### Wallet deletion

A plugin does **not** clean up after a deleted wallet — AQUA does it, for every table that has a
`wallet_id` column, in one transaction. Give any per-wallet table that column and its rows go when
the wallet does; there is no hook to implement and nothing to register.

Use `context.secureStorage` for wallet-scoped secrets; see its
[contract](../../src/plugins/PluginContext.ts) and
[core implementation](../../src/services/storage/SecureStorageService.ts).
AQUA removes these records in `purgeWalletData`, including records without a database index.
Failed secure cleanup aborts deletion before the index is removed, so deletion can be retried.
Swap monitoring stays active until plugin hooks and secure cleanup succeed; the purge stops tracking
immediately before removing database rows.

Implement `onWalletDelete` to stop and await in-flight wallet work before core cleanup starts.
External files or credentials stored outside `context.secureStorage` remain the plugin's responsibility.

---

## Route naming

Plugin screen routes must be declared in `PluginRouteParams` in `src/navigation/types.ts`:

```ts
// src/navigation/types.ts
export type PluginRouteParams = {
  '/plugin/devtoolsScreen': undefined;
  '/plugin/mypluginScreen': undefined; // one line per plugin screen
};
```

Use `as const satisfies keyof PluginRouteParams` when declaring the route constant in your plugin. This produces a TypeScript compile error if the entry is missing:

```ts
// src/plugins/myplugin/index.ts
export const MYPLUGIN_ROUTE =
  '/plugin/mypluginScreen' as const satisfies keyof PluginRouteParams;
//                                    ↑ compile error if not in PluginRouteParams
```

---

## No direct service imports

Plugins must not import AQUA core services directly. ESLint's `no-restricted-imports` rule blocks these patterns in all files under `src/plugins/*/` (except `PluginContextFactory.ts`, which is internal to the app core):

| Blocked import | Use instead |
|---|---|
| `**/services/appService*` | `context.wallet` |
| `**/services/wallet/WalletService*` | `context.balances`, `context.wallet` |
| `**/services/swap/SwapService*` | `context.payments` |
| `**/services/price/**` | `context.format.satoshisToFiat()` |
| `**/services/fee/**` | — (not exposed to plugins) |
| `**/services/gdk/**` | — (not exposed to plugins) |
| `**/services/network/**` | — (not exposed to plugins) |
| `**/services/storage/**` | — (not exposed to plugins) |

**Allowed imports from plugin code:**
- `../PluginContext` — the contract types
- `../../components/**` — AQUA UI components
- `../../theme/**` — theme hook
- `../../navigation/types` — route types (read-only)
- `../../utils/logger` — logging
- Third-party packages (`react`, `react-native`, `@nozbe/watermelondb`, etc.)
- Other files within your own plugin directory

---

## `onInitialize` timing

`onInitialize` is called after:
1. GDK (the wallet library) has connected to both Liquid and Bitcoin networks
2. The wallet mnemonic has been loaded and sessions are active
3. `context.wallet.getCurrent()` returns a non-null wallet

It is safe to call any `AquaPluginContext` method immediately inside `onInitialize`.

---

## Reactive wallet updates

You have two options for responding to wallet switches:

**Option A — `context.wallet.subscribe()` inside `onInitialize`:**
```ts
onInitialize(context) {
  const unsubscribe = context.wallet.subscribe(wallet => {
    // fires immediately with the current wallet, then on every switch
    myService.onWalletChanged(wallet);
  });
  myService.setUnsubscribe(unsubscribe); // store for cleanup if needed
}
```

**Option B — `onWalletChange` lifecycle hook:**
```ts
onWalletChange(walletId, context) {
  // called only on subsequent wallet switches, not on initial load
  myService.onWalletChanged(walletId);
}
```

Use Option A if you need the initial wallet state and reactive updates in one place. Use Option B if you only care about transitions (e.g. clearing per-wallet cache when the user switches).
