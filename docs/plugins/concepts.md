# Concepts & Architecture

## System Architecture

How plugins, the registry, and the app core connect:

```mermaid
graph TD
    App["App.tsx\nimport './src/plugins/registry'"] --> Reg["PluginRegistry\nregister()"]
    AppSvc["AppService\ninitialize()"] --> Cfg["pluginRegistry.configure(factory)"]
    AppSvc --> Init["pluginRegistry.initializeAll()"]
    Cfg --> Factory["PluginContextFactory\ncreatePluginContext()"]
    Factory --> Ctx["AquaPluginContext\n(wallet · payments · balances\ndatabase · format · events)"]
    Init --> Plugin["AquaPlugin\nonInitialize(ctx)"]
    Plugin --> Ctx
    AppSvc --> WC["pluginRegistry.notifyWalletChange()"]
    WC --> Plugin2["AquaPlugin\nonWalletChange(walletId, ctx)"]
```

**Key points:**

- `App.tsx` imports `src/plugins/registry.ts` as a side effect — this triggers all `register()` calls before navigation is set up.
- `AppService` calls `configure()` then `initializeAll()` after GDK connects and the wallet loads.
- `PluginContextFactory` is the only file in the core allowed to import services directly. Plugins never see it.
- The `AquaPluginContext` is created fresh per factory call — it reflects current app state.

---

## Plugin Lifecycle

```mermaid
sequenceDiagram
    participant App
    participant Registry
    participant Plugin

    App->>Registry: configure(factory)
    App->>Registry: initializeAll()
    Registry->>Plugin: onInitialize(context)
    Note over Plugin: store context,<br/>set up subscriptions

    loop On each wallet switch
        App->>Registry: notifyWalletChange(walletId)
        Registry->>Plugin: onWalletChange(walletId, context)
    end
```

**`onInitialize`** is called once when the app finishes starting up. It is safe to call any `AquaPluginContext` method immediately — the wallet is loaded.

**`onWalletChange`** is called on every wallet switch. It is optional. If you only need reactive wallet state, subscribe via `context.wallet.subscribe()` inside `onInitialize` instead — the subscription fires automatically on every switch.

---

## AquaPluginContext Namespaces

```mermaid
graph LR
    Ctx["AquaPluginContext"] --> W["wallet\ngetCurrent()\nsubscribe()"]
    Ctx --> P["payments\ndecodeLightningInvoice()\ngetSwapQuote()\npayLightningInvoice()"]
    Ctx --> B["balances\ngetLbtcBalance()"]
    Ctx --> D["database\ngetCollection()\nwrite()"]
    Ctx --> F["format\ncryptoSats()\nfiat()\nsatoshisToFiat()"]
    Ctx --> E["events\nonAppForeground()"]
    Ctx --> S["secureStorage\nget()\nsave()\ndelete()"]
```

| Namespace | Purpose |
|---|---|
| `wallet` | Read the active wallet ID; subscribe to wallet changes |
| `payments` | Decode Lightning invoices, get swap quotes, pay via L-BTC → Lightning |
| `balances` | Read L-BTC balance in satoshis |
| `database` | Access the plugin's own WatermelonDB tables |
| `format` | Format amounts for display using the user's locale and unit preferences |
| `events` | Subscribe to app lifecycle events (foreground transitions) |
| `secureStorage` | Store secrets isolated by plugin and wallet; core removes them on wallet deletion |

Full method signatures: [AquaPluginContext API reference](./api/PluginContext.md#aquaplugincontext)

---

## Internal Service Pattern

Plugins typically bridge the context to a React screen via an internal service singleton:

```
AquaPlugin.onInitialize(context)
    └── myInternalService.initialize(context)   // store context
            └── context.wallet.subscribe(...)    // set up subscriptions

MyScreen
    └── useMyPlugin()                            // React hook
            └── myInternalService.getContext()   // access stored context
```

This avoids prop-drilling the context through the component tree and keeps the screen decoupled from the lifecycle hook. The DevTools plugin (`src/plugins/devtools/`) follows this pattern.

---

## Registration Order

Plugins are initialised in the order they are registered in `src/plugins/registry.ts`. There is no dependency resolution — if plugin B depends on plugin A's state, register A first.
