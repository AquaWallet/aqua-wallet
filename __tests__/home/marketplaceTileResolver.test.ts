import { AquaIcon } from '../../src/components/Icon/AquaIcon';
import { NEUTRAL_TILE_COLOR } from '../../src/components/Tile/marketplaceGradients';
import {
  allowedTileUrl,
  resolveMarketplaceTile,
} from '../../src/screens/home/marketplaceTileResolver';
import type { TileConfig } from '../../src/screens/home/marketplaceTileRegistry';
import type { MarketplaceTileData } from '../../src/services/marketplace/types';
import BundledTiles from '../../assets/defaultTiles.json';
import { parseMarketplaceTiles } from '../../src/services/marketplace/types';

const HOSTS = new Set(['partner.test']);

const tile = (fields: Partial<MarketplaceTileData> = {}): MarketplaceTileData => ({
  key: 'swaps',
  state: 'active',
  title: 'Config title',
  description: 'Config description',
  translations: {},
  icon: 'gift',
  action: { type: 'native', url: '' },
  color: null,
  ...fields,
});

const nativeTap = jest.fn();
const NATIVE: TileConfig = {
  title: 'App title',
  subtitle: 'App description',
  color: 'swaps',
  icon: AquaIcon.swap,
  onTap: nativeTap,
};

function resolve(data: MarketplaceTileData, native?: TileConfig, language = 'en') {
  const openUrl = jest.fn();
  const config = resolveMarketplaceTile(data, native, { language, openUrl, hosts: HOSTS });
  return { config, openUrl };
}

describe('allowedTileUrl', () => {
  it.each([
    ['an approved host', 'https://partner.test/pay?x=1', 'https://partner.test/pay?x=1'],
    [
      'an approved host with a port and capitals',
      'https://Partner.Test:443/',
      'https://Partner.Test:443/',
    ],
    ['plain http', 'http://partner.test/', null],
    ['another host', 'https://evil.test/', null],
    ['a subdomain of an approved host', 'https://a.partner.test/', null],
    ['an approved host as a prefix', 'https://partner.test.evil.test/', null],
    ['an approved host as user info', 'https://partner.test@evil.test/', null],
    ['an approved host before a backslash', 'https://partner.test\\@evil.test/', null],
    ['another scheme', 'javascript:alert(1)', null],
    ['an empty URL', '', null],
  ])('%s', (_name, url, expected) => {
    expect(allowedTileUrl(url, HOSTS)).toBe(expected);
  });
});

describe('resolveMarketplaceTile', () => {
  it('opens the flow of the app for a native tile it knows', () => {
    const { config } = resolve(tile(), NATIVE);

    expect(config).toMatchObject({ icon: AquaIcon.swap, color: 'swaps', isComingSoon: false });
    expect(config?.onTap).toBe(nativeTap);
  });

  it('hides a native tile this release does not know', () => {
    expect(resolve(tile({ key: 'future_flow' })).config).toBeNull();
  });

  it('shows a URL tile the app has no entry for, with the icon the config names', () => {
    const action = { type: 'url' as const, url: 'https://partner.test/' };
    const { config, openUrl } = resolve(tile({ key: 'partner', action }));

    expect(config).toMatchObject({ icon: AquaIcon.gift, color: NEUTRAL_TILE_COLOR });
    config?.onTap?.();
    expect(openUrl).toHaveBeenCalledWith('https://partner.test/', 'Config title');
  });

  it.each([
    ['hides the tile when it is active', 'active' as const, false],
    ['keeps the teaser when it is coming soon', 'coming_soon' as const, true],
  ])('with a URL on a host that is not approved, %s', (_name, state, shown) => {
    const action = { type: 'url' as const, url: 'https://evil.test/' };
    const { config } = resolve(tile({ key: 'partner', state, action }));

    expect(config !== null).toBe(shown);
    expect(config?.onTap).toBeUndefined();
  });

  it('gives a tile with no action nothing to tap', () => {
    const data = tile({ state: 'coming_soon', action: { type: 'none', url: '' } });
    const { config } = resolve(data, NATIVE);

    expect(config).toMatchObject({ isComingSoon: true, onTap: undefined });
  });

  it('keeps a tile coming soon when only the app says so', () => {
    expect(resolve(tile(), { ...NATIVE, isComingSoon: true }).config?.isComingSoon).toBe(true);
  });

  it('falls back to the default icon for an icon name the app does not have', () => {
    const action = { type: 'url' as const, url: 'https://partner.test/' };
    for (const icon of ['notAnIcon', 'toString', '']) {
      expect(resolve(tile({ key: 'partner', icon, action })).config?.icon).toBe(AquaIcon.link);
    }
  });

  const TRANSLATED = { es: { title: 'Config es', description: 'Config es description' } };
  it.each([
    ['English: the config', 'en', {}, 'Config title', 'Config description'],
    ['English with a region code: the config', 'en-GB', {}, 'Config title', 'Config description'],
    [
      'another language with a config translation',
      'es',
      TRANSLATED,
      'Config es',
      'Config es description',
    ],
    [
      'a language variant with a config translation',
      'es-AR',
      TRANSLATED,
      'Config es',
      'Config es description',
    ],
    [
      'another language with no config translation: the app',
      'es',
      {},
      'App title',
      'App description',
    ],
    [
      'a translation with a title only',
      'es',
      { es: { title: 'Config es' } },
      'Config es',
      'App description',
    ],
  ])('text for %s', (_name, language, translations, title, subtitle) => {
    const { config } = resolve(tile({ translations }), NATIVE, language);

    expect(config).toMatchObject({ title, subtitle });
  });

  it('uses the English of the config when the app has no string for the tile', () => {
    const action = { type: 'url' as const, url: 'https://partner.test/' };
    const { config } = resolve(tile({ key: 'partner', action }), undefined, 'es');

    expect(config).toMatchObject({ title: 'Config title', subtitle: 'Config description' });
  });

  const CONFIG_COLOR = { gradient: ['#112233', '#445566', '#778899'], corner: '#000000' };

  it('uses the color of the app for a tile the app knows, whatever the config has', () => {
    const data = tile({ color: CONFIG_COLOR as MarketplaceTileData['color'] });
    expect(resolve(data, NATIVE).config?.color).toBe('swaps');
    expect(resolve(tile({ color: null }), NATIVE).config?.color).toBe('swaps');
  });

  it.each([
    ['the config color', CONFIG_COLOR, CONFIG_COLOR],
    [
      'the neutral color when a gradient color is not a hex color',
      { ...CONFIG_COLOR, gradient: ['#112233', 'red', '#778899'] },
      NEUTRAL_TILE_COLOR,
    ],
    [
      'the neutral color when the corner is not a hex color',
      { ...CONFIG_COLOR, corner: 'red' },
      NEUTRAL_TILE_COLOR,
    ],
    ['the neutral color when the config has none', null, NEUTRAL_TILE_COLOR],
  ])('uses %s for a tile the app does not know', (_name, color, expected) => {
    const action = { type: 'url' as const, url: 'https://partner.test/' };
    const data = tile({ key: 'partner', action, color: color as MarketplaceTileData['color'] });
    expect(resolve(data).config?.color).toEqual(expected);
  });
});

describe('the bundled tiles', () => {
  it('have the shape the app reads, for the base and each region', () => {
    for (const setup of [BundledTiles.base, ...Object.values(BundledTiles.regions)]) {
      expect(parseMarketplaceTiles(setup)).not.toBeNull();
    }
  });
});

describe('parseMarketplaceTiles', () => {
  it('reads a tile with a gradient and a corner', () => {
    const color = { gradient: ['#112233', '#445566', '#778899'], corner: '#000000' };
    expect(parseMarketplaceTiles([tile({ color } as Partial<MarketplaceTileData>)])).not.toBeNull();
  });

  it.each([
    ['a brand color', { brand: '#112233' }],
    ['a gradient of 2 colors', { gradient: ['#112233', '#445566'], corner: '#000000' }],
    ['no corner', { gradient: ['#112233', '#445566', '#778899'] }],
  ])('rejects %s', (_name, color) => {
    expect(parseMarketplaceTiles([tile({ color } as unknown as MarketplaceTileData)])).toBeNull();
  });
});
