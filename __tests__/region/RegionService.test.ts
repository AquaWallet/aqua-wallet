import { AnkaraEnvironment, setAnkaraEnvironment } from '../../src/config/ankaraConfig';
import { RegionServiceClass } from '../../src/services/region/RegionService';
import { installFetchStub } from '../kit/fakes/fetchStub';

const REGIONS_URL = '/api/v1/marketplace/regions';

const regions = (...list: [name: string, iso: string][]) => ({
  json: { QueryResponse: { Regions: list.map(([Name, ISO]) => ({ Name, ISO })) } },
});

const isoCodes = async (service: RegionServiceClass) =>
  (await service.getRegions()).map(region => region.iso);

describe('RegionService', () => {
  afterEach(() => setAnkaraEnvironment(AnkaraEnvironment.PROD));

  it('sends the build, sorts the regions by name, and keeps the answer', async () => {
    const fetchStub = installFetchStub().on(
      REGIONS_URL,
      regions(['Argentina', 'AR'], ['Mars', 'XM'], ['Luna', 'XL'], ['Antarctica', 'AQ']),
    );
    const service = new RegionServiceClass();

    expect(await isoCodes(service)).toEqual(['AQ', 'AR', 'XL', 'XM']);
    expect(await isoCodes(service)).toEqual(['AQ', 'AR', 'XL', 'XM']);
    expect(fetchStub.calls).toHaveLength(1);
    expect(fetchStub.calls[0].url).toMatch(/\/regions\?build=[^&]+$/);
  });

  it('reads Luna as XL from an Ankara that answers LN', async () => {
    installFetchStub().on(REGIONS_URL, regions(['Argentina', 'AR'], ['Luna', 'LN']));

    expect(await isoCodes(new RegionServiceClass())).toEqual(['AR', 'XL']);
  });

  it('uses the bundled regions when Ankara fails', async () => {
    installFetchStub().on(REGIONS_URL, { status: 500 });

    expect(await isoCodes(new RegionServiceClass())).toEqual(expect.arrayContaining(['AR', 'XL']));
  });

  it('asks the new environment when the environment changes', async () => {
    const fetchStub = installFetchStub().on(
      REGIONS_URL,
      regions(['Argentina', 'AR']),
      regions(['Brazil', 'BR']),
    );
    const service = new RegionServiceClass();
    expect(await isoCodes(service)).toEqual(['AR']);

    setAnkaraEnvironment(AnkaraEnvironment.STAGING);

    expect(service.getCachedRegions()).toBeNull();
    expect(await isoCodes(service)).toEqual(['BR']);
    expect(fetchStub.calls.map(call => new URL(call.url).host)).toEqual([
      'ankara.aquabtc.com',
      'test.aquabtc.com',
    ]);
  });

  it('drops an answer that arrives after the environment changed', async () => {
    installFetchStub().on(REGIONS_URL, regions(['Argentina', 'AR']), regions(['Brazil', 'BR']));
    const service = new RegionServiceClass();

    const fromProd = isoCodes(service);
    setAnkaraEnvironment(AnkaraEnvironment.STAGING);

    expect(await fromProd).toEqual(['BR']);
    expect(await isoCodes(service)).toEqual(['BR']);
  });
});
