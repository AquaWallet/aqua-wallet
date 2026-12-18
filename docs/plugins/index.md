# AQUA Plugin System

A plugin can contribute a **tile + screen pair**, **database tables**, or both. The tile is a Marketplace card; the screen is the React Native screen it opens. Tile and screen must be declared together. Database tables are WatermelonDB collections scoped to the plugin.

Plugins receive a single [`AquaPluginContext`](./api/PluginContext.md#aquaplugincontext) object in `onInitialize`. This is the only entry point to AQUA APIs. Direct imports of core services are blocked by ESLint.

---

## Get started

→ [Quickstart — minimal plugin in 5 minutes](./quickstart.md)

→ [Concepts & Architecture](./concepts.md) — how the registry, context factory, and app service connect

→ [Constraints](./constraints.md) — naming rules, ESLint enforcement, what not to import

---

## API Reference

Generated from `src/plugins/PluginContext.ts` and `src/plugins/PluginRegistry.ts`.

→ [AquaPlugin & AquaPluginContext](./api/PluginContext.md)

→ [PluginRegistry](./api/PluginRegistry.md)
