export type MarketplaceTileState = 'active' | 'coming_soon';

/** `native`: a flow the app holds for the key. `url`: open the URL. `none`: not tappable. */
export type MarketplaceTileActionType = 'native' | 'url' | 'none';

export interface MarketplaceTileText {
  title?: string;
  description?: string;
}

export interface MarketplaceTileData {
  key: string;
  state: MarketplaceTileState;
  /** English; `translations` holds the other languages, keyed by language code. */
  title: string;
  description: string;
  translations: Record<string, MarketplaceTileText>;
  /** Name of an `AquaIcon`. */
  icon: string;
  action: { type: MarketplaceTileActionType; url: string };
  /** Null leaves the color to the app. */
  color: MarketplaceConfigColor | null;
}

/** The tile's 3 gradient colors and its darker bottom left corner, each as #RRGGBB. */
export interface MarketplaceConfigColor {
  gradient: [string, string, string];
  corner: string;
}

/** The tiles that ship with the app: the base setup, and each region that differs from it. */
export interface BundledMarketplaceTiles {
  base: MarketplaceTileData[];
  regions: Record<string, MarketplaceTileData[]>;
}

const STATES: readonly string[] = ['active', 'coming_soon'];
const ACTION_TYPES: readonly string[] = ['native', 'url', 'none'];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const GRADIENT_COLORS = 3;

const isConfigColor = (value: unknown): value is MarketplaceConfigColor =>
  isRecord(value) &&
  Array.isArray(value.gradient) &&
  value.gradient.length === GRADIENT_COLORS &&
  value.gradient.every(color => typeof color === 'string') &&
  typeof value.corner === 'string';

const isTile = (value: unknown): value is MarketplaceTileData =>
  isRecord(value) &&
  typeof value.key === 'string' &&
  typeof value.state === 'string' &&
  STATES.includes(value.state) &&
  typeof value.title === 'string' &&
  typeof value.description === 'string' &&
  isRecord(value.translations) &&
  typeof value.icon === 'string' &&
  isRecord(value.action) &&
  typeof value.action.type === 'string' &&
  ACTION_TYPES.includes(value.action.type) &&
  typeof value.action.url === 'string' &&
  (value.color === null || isConfigColor(value.color));

/** A response or saved copy in another shape is rejected whole, so the next source is used. */
export function parseMarketplaceTiles(value: unknown): MarketplaceTileData[] | null {
  return Array.isArray(value) && value.every(isTile) ? value : null;
}
