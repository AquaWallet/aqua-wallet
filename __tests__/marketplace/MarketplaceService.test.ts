import { TABLES, tableChanges } from '../../src/services/database';
import { MarketplaceServiceClass } from '../../src/services/marketplace/MarketplaceService';
import type { MarketplaceTileData } from '../../src/services/marketplace/types';
import { installFetchStub } from '../kit/fakes/fetchStub';
import { withRealDatabase } from '../kit/helpers';

const SETUP_URL = '/api/v1/config/setup/';
const HOUR_MS = 60 * 60 * 1000;
const FALLBACK_MS = 5 * 60 * 1000;

const tile = (key: string): MarketplaceTileData => ({
  key,
  state: 'active',
  title: key,
  description: '',
  translations: {},
  icon: 'link',
  action: { type: 'native', url: '' },
  color: null,
});

const setup = (tiles: unknown) => ({ json: { marketplace_tiles: tiles } });

const BUNDLED = { base: [tile('bundled_base')], regions: { TZ: [tile('bundled_tz')] } };

function createService() {
  const clock = { now: 1_000_000 };
  const service = new MarketplaceServiceClass({ now: () => clock.now, bundled: BUNDLED });
  return { service, clock };
}

describe('MarketplaceService', () => {
  withRealDatabase();

  it('asks Ankara for the region and keeps the answer for an hour', async () => {
    const fetchStub = installFetchStub().on(
      SETUP_URL,
      setup([tile('first')]),
      setup([tile('second')]),
    );
    const { service, clock } = createService();

    expect(await service.getTiles('tz')).toEqual([tile('first')]);
    clock.now += HOUR_MS - 1;
    expect(await service.getTiles('TZ')).toEqual([tile('first')]);
    expect(fetchStub.calls).toHaveLength(1);
    // The build and OS let Ankara hide tiles from a build under store review.
    expect(fetchStub.calls[0].url).toMatch(/\/setup\/\?build=[^&]+&os=[^&]+&region=TZ$/);

    clock.now += 1;
    expect(await service.getTiles('TZ')).toEqual([tile('second')]);
  });

  it('shares one request between concurrent calls for a region', async () => {
    const fetchStub = installFetchStub().on(SETUP_URL, setup([tile('swaps')]));
    const { service } = createService();

    const [first, second] = await Promise.all([service.getTiles('TZ'), service.getTiles('TZ')]);

    expect(first).toEqual(second);
    expect(fetchStub.calls).toHaveLength(1);
  });

  it('sends no region when none is selected', async () => {
    const fetchStub = installFetchStub().on(SETUP_URL, setup([tile('swaps')]));

    await createService().service.getTiles();

    expect(fetchStub.calls[0].url).not.toContain('region');
  });

  it.each([
    ['Ankara fails', { status: 500 }],
    ['Ankara does not answer in time', { abort: true }],
    ['the response has another shape', setup([{ name: 'swaps', is_active: true }])],
    ['the setup response has no tiles', { json: { flags: [] } }],
  ])('shows the saved tiles of the region when %s', async (_name, failure) => {
    installFetchStub().on(SETUP_URL, setup([tile('saved_tz')]), failure);
    await createService().service.getTiles('TZ');

    // A new service has an empty cache, as after an app restart.
    expect(await createService().service.getTiles('TZ')).toEqual([tile('saved_tz')]);
  });

  it.each([
    ['its own bundled setup', 'TZ', 'bundled_tz'],
    ['the bundled base setup when the app ships none for it', 'AR', 'bundled_base'],
    ['the bundled base setup when no region is selected', undefined, 'bundled_base'],
  ])('with nothing saved, a region gets %s', async (_name, region, expected) => {
    installFetchStub().on(SETUP_URL, { status: 500 });

    expect(await createService().service.getTiles(region)).toEqual([tile(expected)]);
  });

  it('does not show one region the tiles saved for another', async () => {
    installFetchStub().on(SETUP_URL, setup([tile('saved_tz')]), { status: 500 });
    const { service } = createService();
    await service.getTiles('TZ');

    expect(await service.getTiles('ZA')).toEqual([tile('bundled_base')]);
  });

  it('keeps a fallback for five minutes, then asks Ankara again', async () => {
    const fetchStub = installFetchStub().on(SETUP_URL, { status: 500 }, setup([tile('fresh')]));
    const { service, clock } = createService();

    expect(await service.getTiles('TZ')).toEqual([tile('bundled_tz')]);
    clock.now += FALLBACK_MS - 1;
    expect(await service.getTiles('TZ')).toEqual([tile('bundled_tz')]);
    expect(fetchStub.calls).toHaveLength(1);

    clock.now += 1;
    expect(await service.getTiles('TZ')).toEqual([tile('fresh')]);
  });

  it('writes the saved copy only when the tiles changed', async () => {
    installFetchStub().on(
      SETUP_URL,
      setup([tile('same')]),
      setup([tile('same')]),
      setup([tile('new')]),
    );
    const writes: string[] = [];
    const unsubscribe = tableChanges.on(TABLES.appSettings, () => writes.push('write'));
    const { service, clock } = createService();

    for (let load = 0; load < 3; load += 1) {
      await service.getTiles('TZ');
      clock.now += HOUR_MS;
    }
    unsubscribe();

    expect(writes).toHaveLength(2);
  });
});
