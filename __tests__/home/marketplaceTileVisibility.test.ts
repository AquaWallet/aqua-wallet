import { selectVisibleTiles } from '../../src/screens/home/marketplaceTileVisibility';

describe('selectVisibleTiles', () => {
  it.each([
    ['an active tile is live', { is_active: true }, [{ name: 'swaps', comingSoon: false }]],
    [
      'an active tile stays live when also marked coming soon',
      { is_active: true, coming_soon: true },
      [{ name: 'swaps', comingSoon: false }],
    ],
    [
      'an inactive tile marked coming soon is a teaser',
      { is_active: false, coming_soon: true },
      [{ name: 'swaps', comingSoon: true }],
    ],
    ['an inactive tile is hidden', { is_active: false, coming_soon: false }, []],
    ['an inactive tile from a server without the field is hidden', { is_active: false }, []],
  ])('%s', (_name, fields, expected) => {
    expect(selectVisibleTiles([{ name: 'swaps', ...fields }], 'AR')).toEqual(expected);
  });

  it.each([
    ['inside its region', 'TZ', [{ name: 'chapsmart', comingSoon: true }]],
    ['outside its region', 'AR', []],
    ['with no region selected', undefined, []],
  ])('a region-limited coming-soon tile %s', (_name, region, expected) => {
    const tiles = [{ name: 'chapsmart', is_active: false, coming_soon: true }];
    expect(selectVisibleTiles(tiles, region)).toEqual(expected);
  });

  it.each([
    ['top_up_depix', 'BR', true],
    ['top_up_depix', 'AR', false],
    ['dolphin_card', 'AQ', true],
    ['dolphin_card', 'LN', true],
    ['dolphin_card', 'XM', true],
    ['dolphin_card', 'AR', false],
    ['lendasat', 'AQ', true],
    ['lendasat', 'LN', true],
    ['lendasat', 'XM', true],
    ['lendasat', 'AR', false],
  ])('%s in region %s is visible: %s', (name, region, visible) => {
    const tiles = [{ name, is_active: true }];
    expect(selectVisibleTiles(tiles, region)).toHaveLength(visible ? 1 : 0);
  });

  it('keeps the server order', () => {
    const tiles = [
      { name: 'gift_cards', is_active: false, coming_soon: true },
      { name: 'swaps', is_active: true },
    ];
    expect(selectVisibleTiles(tiles, 'AR').map(tile => tile.name)).toEqual(['gift_cards', 'swaps']);
  });
});
