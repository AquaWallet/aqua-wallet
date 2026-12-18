[**aquaneo**](README.md)

***

[aquaneo](README.md) / PluginRegistry

# PluginRegistry

## Classes

### PluginRegistry

Central registry for all AQUA plugins.

A plugin may declare its own namespaced SQLite tables (`database.tables`); the
registry validates them (`plugin_{id}_` prefix, no cross-plugin or core
collision), exposes their DDL to `DatabaseService.applyPluginSchema()`, and
hands each plugin a `context.database` scoped to only its declared tables.

**Ordering requirement:** `configure()` must be called before `initializeAll()`.
Both are called by `AppService.initialize()` — plugins do not need to call
either method directly.

#### Constructors

##### Constructor

```ts
new PluginRegistry(): PluginRegistry;
```

###### Returns

[`PluginRegistry`](#pluginregistry)

#### Methods

##### configure()

```ts
configure(factory): void;
```

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `factory` | () => [`PluginHostContext`](PluginContext.md#pluginhostcontext) |

###### Returns

`void`

##### getAllPluginCreateStatements()

```ts
getAllPluginCreateStatements(): string[];
```

###### Returns

`string`[]

##### getAllPluginTableNames()

```ts
getAllPluginTableNames(): string[];
```

###### Returns

`string`[]

##### getMarketplaceTiles()

```ts
getMarketplaceTiles(): PluginMarketplaceTileConfig[];
```

###### Returns

[`PluginMarketplaceTileConfig`](#pluginmarketplacetileconfig)[]

##### getScreenRegistrations()

```ts
getScreenRegistrations(): PluginScreenRegistration[];
```

###### Returns

[`PluginScreenRegistration`](#pluginscreenregistration)[]

##### initializeAll()

```ts
initializeAll(): Promise<void>;
```

###### Returns

`Promise`\<`void`\>

##### notifyWalletChange()

```ts
notifyWalletChange(walletId): Promise<void>;
```

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `walletId` | `string` \| `null` |

###### Returns

`Promise`\<`void`\>

##### notifyWalletDelete()

```ts
notifyWalletDelete(walletId): Promise<void>;
```

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `walletId` | `string` |

###### Returns

`Promise`\<`void`\>

##### register()

```ts
register(plugin): void;
```

###### Parameters

| Parameter | Type |
| ------ | ------ |
| `plugin` | [`AquaPlugin`](PluginContext.md#aquaplugin) |

###### Returns

`void`

## Interfaces

### PluginMarketplaceTileConfig

#### Properties

| Property | Type |
| ------ | ------ |
| <a id="isenabled"></a> `isEnabled` | `boolean` |
| <a id="pluginid"></a> `pluginId` | `string` |
| <a id="routekey"></a> `routeKey` | `string` |
| <a id="tile"></a> `tile` | [`AquaPluginTile`](PluginContext.md#aquaplugintile-1) |

***

### PluginScreenRegistration

#### Properties

| Property | Type |
| ------ | ------ |
| <a id="component"></a> `component` | `ComponentType` |
| <a id="pluginid-1"></a> `pluginId` | `string` |
| <a id="routekey-1"></a> `routeKey` | `string` |

## Variables

### pluginRegistry

```ts
const pluginRegistry: PluginRegistry;
```
