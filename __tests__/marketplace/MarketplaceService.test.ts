import { tilesUrl } from '../../src/services/marketplace/MarketplaceService';

describe('tilesUrl', () => {
  it.each([
    ['android', '300', 'https://a.test/api/v1/marketplace/tiles/?build=300&os=android'],
    ['ios', '215', 'https://a.test/api/v1/marketplace/tiles/?build=215&os=ios'],
  ])('sends the build and os for %s', (os, build, expected) => {
    expect(tilesUrl('https://a.test', build, os)).toBe(expected);
  });
});
