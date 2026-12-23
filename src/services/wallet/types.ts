/**
 * Wallet asset domain model.
 *
 * - AssetId is the app-wide identifier (also covers Lightning and non-Liquid USDt chains that have
 *   no on-chain Liquid asset).
 * - AssetLiquidId isn't Liquid-only in practice: LBTC/USDt/DePix/EURx/MEX are real Liquid hex IDs,
 *   but AssetLiquidId.BTC ('btc') is a non-hex sentinel that toLiquidId() also returns for
 *   AssetId.BTC and AssetId.LIGHTNING (used to key GDK's Bitcoin-network satoshi maps too, e.g.
 *   useTransactions' mapTransaction) — it returns '' only for AssetIds with no GDK asset-key at all
 *   (alt-chain USDt, UNKNOWN).
 * - Most known assets are immutable singletons in ASSET_REGISTRY, accessed via
 *   Asset.fromId()/fromLiquidId() — but AssetId.USDT_TON and AssetId.USDT_TETHER are NOT
 *   registered: Asset.fromId(USDT_TON) silently falls back to UNKNOWN, and USDT_TETHER is
 *   constructed ad hoc as a virtual menu-grouping parent (see menuAssetStructure.ts).
 */
import { t } from '../../i18n';

export enum AssetLiquidId {
  BTC = 'btc',
  LBTC = '6f0279e9ed041c3d710a9f57d0c02928416460c4b722ae3457a11eec381c526d', // Liquid Bitcoin mainnet
  USDt = 'ce091c998b83c78bb71a632313ba3760f1763d9cfcffae02258ffa9865a37bd2',
  JPYS = '3438ecb49fc45c08e687de4749ed628c511e326460ea4336794e1cf02741329e',
  EURx = '18729918ab4bca843656f08d4dd877bed6641fbd596a0a963abbf199cfeb3cec',
  MEX = '26ac924263ba547b706251635550a8649545ee5c074fe5db8d7140557baaf32e',
  DePix = '02f22f8d9c76ab41661a2729e4752e2c5d1a263012141b86ea98af5472df5189',
}

/**
 * Testnet Liquid asset IDs
 * TODO: Refactor to integrate with AssetLiquidId when adding proper testnet support
 */
export const TESTNET_LIQUID_ASSET_IDS = {
  LBTC: '144c654344aa716d6f3abcc1ca90e5641e4e2a7f633bc09fe3baf64585819a49',
  USDt: 'b612eb46313a2cd6ebabd8b7a8eed5696e29898b87a43bff41c94f51acef9d73',
  MEX: '485ff8a902ad063bd8886ef8cfc0d22a068d14dcbe6ae06cf3f904dc581fbd2b',
  EURx: '58af36e1b529b42f3e4ccce812924380058cae18b2ad26c89805813a9db25980',
};

export enum AssetId {
  BTC = 'btc',
  LBTC = 'lbtc',
  LIGHTNING = 'lightning',
  USDT_ETH = 'eth-usdt',
  USDT_TRX = 'trx-usdt',
  USDT_BEP = 'bep-usdt',
  USDT_SOL = 'sol-usdt',
  USDT_POL = 'pol-usdt',
  USDT_TON = 'ton-usdt',
  USDT_LIQUID = 'usdt-liquid',
  USDT_TETHER = 'usdt-tether', // Parent Tether USDt icon
  DEPIX = 'depix',
  EURX = 'eurx',
  MEXAS = 'mexas', // Mexico (currently no liquidity)
  // Null Object for invalid/unknown assets
  UNKNOWN = 'unknown',
}

/**
 * Which asset pays a transaction's network fee.
 *
 * Liquid fees are denominated in L-BTC (the policy asset) and Bitcoin fees in BTC —
 * except SideSwap Taxi, which charges the fee in the sent asset itself. One definition
 * on purpose: the pending-balance arithmetic, the transaction list and the fee
 * formatter all read it, and a drifted copy would attribute the same broadcast's fee
 * to different assets in different screens.
 */
export function feeAssetIdFor(asset: Asset, isTaxiFee = false): AssetId {
  if (isTaxiFee) return asset.id;
  return asset.isLiquidNetwork() ? AssetId.LBTC : AssetId.BTC;
}

/** What GDK last reported for an asset. Stored; never shown directly. */
export interface SettledBalance {
  spendable: number; // satoshis
}

/**
 * `displayBalance` is what the user owns: labels and totals show it, and while a
 * spend is in flight it carries the pending corrections so it neither dips nor
 * overstates. `spendable` is what GDK can fund right now: amount validation, fee
 * affordability and max-amount math use it. Produced by walletService.getBalance() —
 * the corrected figure exists nowhere else, so a stale read is unrepresentable.
 */
export interface AssetBalance extends SettledBalance {
  displayBalance: number; // satoshis
}

export const EMPTY_BALANCE: AssetBalance = {
  displayBalance: 0,
  spendable: 0,
};

export enum WalletEvent {
  BALANCE_UPDATED = 'balance_updated',
  TRANSACTIONS_UPDATED = 'transactions_updated',
  TRANSACTION = 'transaction',
  BLOCK = 'block',
  NETWORK_STATUS = 'network_status',
  PRICE_UPDATED = 'price_updated',
}

// ═══════════════════════════════════════════════════════════════════════════
// ASSET CLASS (New immutable design)
// ═══════════════════════════════════════════════════════════════════════════

export type NetworkType = 'bitcoin' | 'liquid' | 'lightning' | 'unknown';

export interface AssetDefinition {
  id: AssetId;
  ticker: string;
  name: string;
  precision: number;
  order: number;
  network: NetworkType;
  tokenStandard?: string;
}

export const USDT_ASSET_IDS: ReadonlySet<AssetId> = new Set([
  AssetId.USDT_LIQUID,
  AssetId.USDT_ETH,
  AssetId.USDT_TRX,
  AssetId.USDT_BEP,
  AssetId.USDT_SOL,
  AssetId.USDT_POL,
  AssetId.USDT_TON,
  AssetId.USDT_TETHER,
]);

/**
 * Set of all stablecoin asset IDs (USDT variants + DePix, EURx, MEXas).
 * Used for compact display precision in summary views.
 */
export const STABLECOIN_ASSET_IDS: ReadonlySet<AssetId> = new Set([
  ...USDT_ASSET_IDS,
  AssetId.DEPIX,
  AssetId.EURX,
  AssetId.MEXAS,
]);

const swappedLabel = (isSend: boolean, ticker: string): string =>
  t(isSend ? 'assetTransactionsTypeSwapFrom' : 'assetTransactionsTypeSwapTo', { ticker });

/**
 * Immutable asset definition with convenience methods.
 * Does NOT hold runtime state (balance, transactions) — that stays in WalletService.
 *
 * Usage:
 *   const btc = Asset.fromId(AssetId.BTC);
 *   if (btc.isBtcLike()) { ... }
 *   const name = btc.getDisplayName();
 */
export class Asset {
  readonly id: AssetId;
  readonly ticker: string;
  readonly name: string;
  readonly precision: number;
  readonly order: number;
  readonly network: NetworkType;
  readonly tokenStandard?: string;

  constructor(data: AssetDefinition) {
    this.id = data.id;
    this.ticker = data.ticker;
    this.name = data.name;
    this.precision = data.precision;
    this.order = data.order;
    this.network = data.network;
    this.tokenStandard = data.tokenStandard;
  }

  /**
   * These are external USDT variants that can be swapped to/from L-USDt via SideShift
   */
  static get altUsdtVariants(): Asset[] {
    return [
      Asset.fromId(AssetId.USDT_ETH),
      Asset.fromId(AssetId.USDT_TRX),
      Asset.fromId(AssetId.USDT_BEP),
      Asset.fromId(AssetId.USDT_SOL),
      Asset.fromId(AssetId.USDT_POL),
    ];
  }

  static all(): Asset[] {
    return Array.from(ASSET_REGISTRY.values()).filter(a => !a.isUnknown());
  }

  /**
   * Get Asset from AssetId. Always returns an Asset (UNKNOWN if not found).
   */
  static fromId(id: AssetId): Asset {
    return ASSET_REGISTRY.get(id) ?? ASSET_REGISTRY.get(AssetId.UNKNOWN)!;
  }

  /**
   * Get Asset from Liquid network asset ID (hex string). Always returns an Asset (UNKNOWN if not found).
   */
  static fromLiquidId(liquidId: string): Asset {
    return LIQUID_ID_REGISTRY.get(liquidId) ?? ASSET_REGISTRY.get(AssetId.UNKNOWN)!;
  }

  // ═══════════════════════════════════════════════════════════════
  // TYPE CHECKS - Identity
  // ═══════════════════════════════════════════════════════════════

  isBTC(): boolean {
    return this.id === AssetId.BTC;
  }

  isLBTC(): boolean {
    return this.id === AssetId.LBTC;
  }

  isLightning(): boolean {
    return this.id === AssetId.LIGHTNING;
  }

  // ═══════════════════════════════════════════════════════════════
  // TYPE CHECKS - Network
  // ═══════════════════════════════════════════════════════════════

  isBitcoinNetwork(): boolean {
    return this.network === 'bitcoin';
  }

  isLiquidNetwork(): boolean {
    return this.network === 'liquid';
  }

  // ═══════════════════════════════════════════════════════════════
  // TYPE CHECKS - Categories
  // ═══════════════════════════════════════════════════════════════

  /** BTC, L-BTC, or Lightning - uses sats/BTC display units */
  isBtcLike(): boolean {
    return this.id === AssetId.BTC || this.id === AssetId.LBTC || this.id === AssetId.LIGHTNING;
  }

  isLayerTwo(): boolean {
    return this.isLightning() || this.isLBTC();
  }

  /** BTC or L-BTC - can be swapped via SideSwap */
  isSwappable(): boolean {
    return this.isBTC() || this.isLBTC();
  }

  hasFiatRate(): boolean {
    return this.isBtcLike();
  }

  // ═══════════════════════════════════════════════════════════════
  // TYPE CHECKS - USDT
  // ═══════════════════════════════════════════════════════════════

  isAnyUsdt(): boolean {
    return USDT_ASSET_IDS.has(this.id);
  }

  isUsdtLiquid(): boolean {
    return this.id === AssetId.USDT_LIQUID;
  }

  isAltUsdt(): boolean {
    return this.isAnyUsdt() && !this.isUsdtLiquid();
  }

  isStablecoin(): boolean {
    return STABLECOIN_ASSET_IDS.has(this.id);
  }

  // ═══════════════════════════════════════════════════════════════
  // TYPE CHECKS - UI State
  // ═══════════════════════════════════════════════════════════════

  /** Has a Manage Assets switch. */
  isRemovable(): boolean {
    return !this.isBTC() && !this.isLBTC();
  }

  /** Switched on while no preference is saved for it. */
  isEnabledByDefault(): boolean {
    return !this.isRemovable() || this.isUsdtLiquid();
  }

  /** Compatible assets can be treated as interchangeable in send/receive */
  isCompatibleWith(other: Asset): boolean {
    if (this.isLayerTwo()) {
      return other.isLayerTwo();
    }
    if (this.isBTC()) {
      return other.isLightning() || other.isBTC();
    }
    if (this.isAnyUsdt()) {
      return other.isAnyUsdt();
    }
    return this.id === other.id;
  }

  /** Get the "redirect" asset for swaps (Lightning → L-BTC, altUsdt → L-USDt) */
  getRedirectAsset(): Asset {
    if (this.isLightning()) return Asset.fromId(AssetId.LBTC);
    if (this.isAltUsdt()) return Asset.fromId(AssetId.USDT_LIQUID);
    return this;
  }

  // ═══════════════════════════════════════════════════════════════
  // DISPLAY METHODS
  // ═══════════════════════════════════════════════════════════════

  getDisplayName(): string {
    if (this.isLBTC()) return t('l2Bitcoin');
    return this.name;
  }

  getSubtitle(): string {
    switch (this.id) {
      case AssetId.USDT_LIQUID:
        return 'Liquid USDT';
      case AssetId.USDT_ETH:
      case AssetId.USDT_TRX:
      case AssetId.USDT_BEP:
      case AssetId.USDT_SOL:
      case AssetId.USDT_POL:
      case AssetId.USDT_TON:
      case AssetId.USDT_TETHER:
        return t('assetSubtitleToFromLUsdt');
      case AssetId.BTC:
        return t('assetSubtitleBitcoinNetwork');
      case AssetId.LIGHTNING:
        return t('assetSubtitleLightningNetwork');
      case AssetId.LBTC:
        return t('assetSubtitleLiquidAndLightning');
      case AssetId.DEPIX:
        return 'Liquid DePix';
      case AssetId.EURX:
        return 'Liquid PEGx EURx';
      case AssetId.MEXAS:
        return 'Liquid Mexas';
      default:
        return '';
    }
  }

  getSelectorSubtitle(type: 'send' | 'receive'): string {
    const isSend = type === 'send';
    if (this.isBTC()) return 'BTC';
    if (this.isLBTC()) return 'L-BTC';
    if (this.isLightning()) return swappedLabel(isSend, 'L-BTC');
    if (this.isUsdtLiquid()) return '';
    if (this.isAltUsdt()) return swappedLabel(isSend, 'Liquid USDT');
    return '';
  }

  getHomeDisplayName(): string {
    if (this.isUsdtLiquid()) return 'Tether USDT';
    return this.getDisplayName();
  }

  getAssetPrecision(): number {
    return this.precision;
  }

  getNetworkDisplayName(): string {
    switch (this.id) {
      case AssetId.USDT_ETH:
        return 'Ethereum';
      case AssetId.USDT_TRX:
        return 'Tron';
      case AssetId.USDT_BEP:
        return 'Binance';
      case AssetId.USDT_SOL:
        return 'Solana';
      case AssetId.USDT_POL:
        return 'Polygon';
      case AssetId.USDT_TON:
        return 'TON';
      case AssetId.BTC:
        return 'Bitcoin';
      case AssetId.LBTC:
      case AssetId.USDT_LIQUID:
      case AssetId.DEPIX:
      case AssetId.EURX:
      case AssetId.MEXAS:
        return 'Liquid';
      case AssetId.LIGHTNING:
        return 'Lightning';
      default:
        return this.network || this.ticker;
    }
  }

  // ═══════════════════════════════════════════════════════════════
  // LIQUID ID CONVERSION
  // ═══════════════════════════════════════════════════════════════

  /**
   * Get Liquid network asset ID (hex string) for this asset.
   * Returns empty string for assets without Liquid ID (alt-USDT, Lightning, etc.)
   */
  toLiquidId(): string {
    switch (this.id) {
      case AssetId.BTC:
        return AssetLiquidId.BTC;
      case AssetId.LBTC:
        return AssetLiquidId.LBTC;
      case AssetId.USDT_LIQUID:
        return AssetLiquidId.USDt;
      case AssetId.LIGHTNING:
        return AssetLiquidId.BTC;
      case AssetId.DEPIX:
        return AssetLiquidId.DePix;
      case AssetId.EURX:
        return AssetLiquidId.EURx;
      case AssetId.MEXAS:
        return AssetLiquidId.MEX;
      default:
        return '';
    }
  }

  isUnknown(): boolean {
    return this.id === AssetId.UNKNOWN;
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// ASSET REGISTRY (singleton instances)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Single source of truth for all Asset instances.
 * Assets are immutable singletons - use Asset.fromId(AssetId.X) to access.
 */
const ASSET_REGISTRY: ReadonlyMap<AssetId, Asset> = new Map<AssetId, Asset>([
  [
    AssetId.BTC,
    new Asset({
      id: AssetId.BTC,
      ticker: 'BTC',
      name: 'Bitcoin',
      precision: 8,
      order: 0,
      network: 'bitcoin',
    }),
  ],
  [
    AssetId.LBTC,
    new Asset({
      id: AssetId.LBTC,
      ticker: 'L-BTC',
      name: 'Liquid Bitcoin',
      precision: 8,
      order: 1,
      network: 'liquid',
    }),
  ],
  [
    AssetId.LIGHTNING,
    new Asset({
      id: AssetId.LIGHTNING,
      ticker: 'BTC',
      name: 'Lightning',
      precision: 8,
      order: 2,
      network: 'lightning',
    }),
  ],
  [
    AssetId.USDT_LIQUID,
    new Asset({
      id: AssetId.USDT_LIQUID,
      ticker: 'USDT',
      name: 'Liquid USDT',
      precision: 8,
      order: 3,
      network: 'liquid',
    }),
  ],
  [
    AssetId.DEPIX,
    new Asset({
      id: AssetId.DEPIX,
      ticker: 'DePix',
      name: 'DePix',
      precision: 8,
      order: 4,
      network: 'liquid',
    }),
  ],
  [
    AssetId.EURX,
    new Asset({
      id: AssetId.EURX,
      ticker: 'EURx',
      name: 'PEGx EURx',
      precision: 8,
      order: 5,
      network: 'liquid',
    }),
  ],
  [
    AssetId.MEXAS,
    new Asset({
      id: AssetId.MEXAS,
      ticker: 'MEX',
      name: 'Mexas',
      precision: 8,
      order: 6,
      network: 'liquid',
    }),
  ],
  [
    AssetId.USDT_ETH,
    new Asset({
      id: AssetId.USDT_ETH,
      ticker: 'USDT',
      name: 'Ethereum USDT',
      precision: 8,
      order: 10,
      network: 'liquid',
      tokenStandard: 'ERC-20',
    }),
  ],
  [
    AssetId.USDT_TRX,
    new Asset({
      id: AssetId.USDT_TRX,
      ticker: 'USDT',
      name: 'Tron USDT',
      precision: 8,
      order: 11,
      network: 'liquid',
      tokenStandard: 'TRC-20',
    }),
  ],
  [
    AssetId.USDT_BEP,
    new Asset({
      id: AssetId.USDT_BEP,
      ticker: 'USDT',
      name: 'Binance USDT',
      precision: 8,
      order: 12,
      network: 'liquid',
      tokenStandard: 'BEP-20',
    }),
  ],
  [
    AssetId.USDT_SOL,
    new Asset({
      id: AssetId.USDT_SOL,
      ticker: 'USDT',
      name: 'Solana USDT',
      precision: 8,
      order: 13,
      network: 'liquid',
      tokenStandard: 'SPL',
    }),
  ],
  [
    AssetId.USDT_POL,
    new Asset({
      id: AssetId.USDT_POL,
      ticker: 'USDT',
      name: 'Polygon USDT',
      precision: 8,
      order: 14,
      network: 'liquid',
    }),
  ],
  [
    AssetId.UNKNOWN,
    new Asset({
      id: AssetId.UNKNOWN,
      ticker: 'UNKNOWN',
      name: 'Unknown Asset',
      precision: 8,
      order: 999,
      network: 'unknown',
    }),
  ],
]);

const LIQUID_ID_REGISTRY: ReadonlyMap<string, Asset> = new Map<string, Asset>([
  [AssetLiquidId.BTC, ASSET_REGISTRY.get(AssetId.BTC)!],
  [AssetLiquidId.LBTC, ASSET_REGISTRY.get(AssetId.LBTC)!],
  [AssetLiquidId.USDt, ASSET_REGISTRY.get(AssetId.USDT_LIQUID)!],
  [AssetLiquidId.DePix, ASSET_REGISTRY.get(AssetId.DEPIX)!],
  [AssetLiquidId.EURx, ASSET_REGISTRY.get(AssetId.EURX)!],
  [AssetLiquidId.MEX, ASSET_REGISTRY.get(AssetId.MEXAS)!],
]);

/** The assets every wallet holds balances for; the Wallet tab and Manage Assets show all but BTC. */
export const WALLET_ASSET_IDS: readonly AssetId[] = [
  AssetId.BTC,
  AssetId.LBTC,
  AssetId.USDT_LIQUID,
  AssetId.DEPIX,
  AssetId.EURX,
  AssetId.MEXAS,
];

export enum AssetMenuType {
  SEND = 'send',
  RECEIVE = 'receive',
}

export interface AssetUiModel {
  asset: Asset;
  name?: string;
  subtitle: string;
  formattedBalance?: string;
  formattedFiatBalance?: string;
}
