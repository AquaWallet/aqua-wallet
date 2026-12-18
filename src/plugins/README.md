# AQUA Plugin System

Plugins extend the AQUA wallet by contributing a Marketplace tile, a screen, and optionally WatermelonDB tables — all through a narrow, versioned API surface (`AquaPluginContext`) with no direct access to core services.

Full documentation (architecture diagrams, quickstart, API reference): [`docs/plugins/`](../../docs/plugins/index.md)

---

## Files

| File | Role |
|------|------|
| `PluginContext.ts` | All plugin-facing types and interfaces |
| `PluginRegistry.ts` | Registry class + `pluginRegistry` singleton |
| `PluginContextFactory.ts` | Factory that builds `AquaPluginContext` from core services (internal) |
| `registry.ts` | The only file that imports and registers individual plugins |
| `index.ts` | Barrel export for the plugin infrastructure |
| `devtools/` | Reference plugin — demonstrates every context namespace |
