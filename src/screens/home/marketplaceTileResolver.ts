import { AquaIcon } from '../../components/Icon/AquaIcon';
import {
  NEUTRAL_TILE_COLOR,
  type MarketplaceTileColor,
} from '../../components/Tile/marketplaceGradients';
import type { MarketplaceTileData } from '../../services/marketplace/types';
import { logger } from '../../utils/logger';
import type { TileConfig } from './marketplaceTileRegistry';

const LOG_TAG = 'MarketplaceTileResolver';

/**
 * The hosts a tile from the config may open. The config can change without a release, so a
 * changed or stolen config must not be able to send users to a host no release has approved.
 */
export const MARKETPLACE_URL_HOSTS: ReadonlySet<string> = new Set(['chapsmart.com']);

const HTTPS_AUTHORITY = /^https:\/\/([^/?#]+)/i;
// URL parsers do not agree on where the host ends when one of these is present.
const AMBIGUOUS_CHARACTER = /[\\\s]/;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** The URL when it is https and on an approved host, else null. */
export function allowedTileUrl(
  url: string,
  hosts: ReadonlySet<string> = MARKETPLACE_URL_HOSTS,
): string | null {
  const trimmed = url.trim();
  if (AMBIGUOUS_CHARACTER.test(trimmed)) return null;
  const authority = HTTPS_AUTHORITY.exec(trimmed)?.[1];
  // `https://chapsmart.com@evil.test` opens evil.test, so an authority with user info is refused.
  if (!authority || authority.includes('@')) return null;
  const host = authority.replace(/:\d+$/, '').toLowerCase();
  return hosts.has(host) ? trimmed : null;
}

export interface TileResolverContext {
  /** The app language, for example `es` or `pt-BR`. */
  language: string;
  openUrl: (url: string, title: string) => void;
  hosts?: ReadonlySet<string>;
}

function tileText(
  tile: MarketplaceTileData,
  native: TileConfig | undefined,
  language: string,
): { title: string; subtitle: string } {
  const baseLanguage = language.split('-')[0];
  const translated = tile.translations[language] ?? tile.translations[baseLanguage] ?? {};
  // The config has English only until someone adds a translation, so in another language the
  // string that shipped with the app comes before the config's English.
  const isEnglish = baseLanguage === 'en';
  return {
    title: translated.title || (isEnglish && tile.title) || native?.title || tile.title || tile.key,
    subtitle:
      translated.description ||
      (isEnglish && tile.description) ||
      native?.subtitle ||
      tile.description,
  };
}

function tileColor(
  tile: MarketplaceTileData,
  native: TileConfig | undefined,
): MarketplaceTileColor {
  // The palette of the app has a layout that a config color cannot give, so the config colors
  // only a tile the app does not know.
  if (native) return native.color;
  const { color } = tile;
  if (color && [...color.gradient, color.corner].every(hex => HEX_COLOR.test(hex))) {
    return color;
  }
  return NEUTRAL_TILE_COLOR;
}

type GlyphIcon = typeof AquaIcon.link;

// The config names the icon, so the name is checked at run time; an unknown one gets the default.
const configIcon = (name: string): GlyphIcon =>
  Object.prototype.hasOwnProperty.call(AquaIcon, name)
    ? (AquaIcon as unknown as Record<string, GlyphIcon>)[name]
    : AquaIcon.link;

/**
 * What the Marketplace shows for one tile of the config. `native` is the app's own entry for the
 * tile key, when it has one. Null hides the tile: this release cannot open it.
 */
export function resolveMarketplaceTile(
  tile: MarketplaceTileData,
  native: TileConfig | undefined,
  { language, openUrl, hosts }: TileResolverContext,
): TileConfig | null {
  const isComingSoon = tile.state === 'coming_soon' || native?.isComingSoon === true;
  const { title, subtitle } = tileText(tile, native, language);

  let onTap: (() => void) | undefined;
  if (tile.action.type === 'native') {
    // A key this release does not know is a flow it does not have.
    if (!native) return null;
    onTap = native.onTap;
  } else if (tile.action.type === 'url') {
    const url = allowedTileUrl(tile.action.url, hosts);
    if (url) {
      onTap = () => openUrl(url, title);
    } else if (!isComingSoon) {
      logger.warn(LOG_TAG, `Tile ${tile.key} hidden: its URL is not on an approved https host`);
      return null;
    }
  }

  const look = native ?? { icon: configIcon(tile.icon) };
  return {
    ...look,
    title,
    subtitle,
    color: tileColor(tile, native),
    isComingSoon,
    onTap,
  };
}
