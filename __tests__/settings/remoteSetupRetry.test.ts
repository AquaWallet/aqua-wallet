/**
 * Remote setup config retry
 *
 * The setup config is the only source of the Lightning hosts, so a fetch that
 * failed has to be retried without a restart: on demand, and when connectivity
 * comes back.
 */

const mockGetSetup = jest.fn();
jest.mock('../../src/services/settings/AnkaraConfigClient', () => ({
  getAnkaraConfigClient: () => ({ getSetup: mockGetSetup }),
}));

jest.mock('../../src/services/connectivity/ConnectivityService', () => {
  const handlers: Record<string, Array<(...args: unknown[]) => void>> = {};
  return {
    connectivityService: {
      on: (event: string, handler: (...args: unknown[]) => void) => {
        (handlers[event] = handlers[event] ?? []).push(handler);
      },
      off: (event: string, handler: (...args: unknown[]) => void) => {
        handlers[event] = (handlers[event] ?? []).filter(h => h !== handler);
      },
      getIsConnected: () => true,
      __emit: (event: string, ...args: unknown[]) =>
        [...(handlers[event] ?? [])].forEach(h => h(...args)),
      __listeners: (event: string) => (handlers[event] ?? []).length,
    },
  };
});

type FeatureFlagsModule = typeof import('../../src/services/settings/FeatureFlagsService');
type ConnectivityProbe = {
  __emit: (event: string, ...args: unknown[]) => void;
  __listeners: (event: string) => number;
};

const SUBMARINE_KEY = 'submarine-ln-swaps-mainnet';
const CONFIG = {
  date: '2026-09-14',
  flags: [],
  base_urls: { [SUBMARINE_KEY]: 'https://indra.test/v2' },
};

/** Lets the async retry chain settle without real timers. */
const flush = (): Promise<void> => new Promise(resolve => setImmediate(resolve));

/**
 * The service is a singleton holding the config in memory, so every test gets
 * a fresh module registry rather than the previous test's state.
 */
function load(): {
  service: FeatureFlagsModule['featureFlagsService'];
  connectivity: ConnectivityProbe;
} {
  jest.resetModules();
  // require, not import: a static import would hand every test the same instance, and this
  // jest setup does not transform dynamic import.
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { featureFlagsService } = require('../../src/services/settings/FeatureFlagsService');
  const { connectivityService } = require('../../src/services/connectivity/ConnectivityService');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return { service: featureFlagsService, connectivity: connectivityService };
}

beforeEach(() => {
  mockGetSetup.mockReset();
  // A failed fetch arms a retry timer. Left real, it outlives the test and
  // holds the worker open; setImmediate stays real so flush() still settles.
  jest.useFakeTimers({ doNotFake: ['setImmediate'] });
});

afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

describe('FeatureFlagsService.ensureRemoteSetup', () => {
  it('fetches when no config has been received yet', async () => {
    const { service } = load();
    mockGetSetup.mockResolvedValue(CONFIG);

    await service.ensureRemoteSetup();

    expect(mockGetSetup).toHaveBeenCalledTimes(1);
    expect(service.getRemoteBaseUrl(SUBMARINE_KEY)).toBe('https://indra.test/v2');
  });

  it('leaves a config that is already loaded alone', async () => {
    const { service } = load();
    mockGetSetup.mockResolvedValue(CONFIG);
    await service.fetchRemoteSetup();

    await service.ensureRemoteSetup();

    expect(mockGetSetup).toHaveBeenCalledTimes(1);
  });

  it('shares one request between concurrent callers', async () => {
    const { service } = load();
    let deliver!: (config: typeof CONFIG) => void;
    mockGetSetup.mockReturnValue(new Promise(resolve => (deliver = resolve)));

    const first = service.ensureRemoteSetup();
    const second = service.ensureRemoteSetup();
    deliver(CONFIG);
    await Promise.all([first, second]);

    expect(mockGetSetup).toHaveBeenCalledTimes(1);
  });
});

describe('FeatureFlagsService retry after a failed fetch', () => {
  it('fetches again when connectivity returns, and tells subscribers', async () => {
    const { service, connectivity } = load();
    const onSetup = jest.fn();
    service.subscribeRemoteSetup(onSetup);
    mockGetSetup.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(CONFIG);

    await service.fetchRemoteSetup();
    expect(service.getRemoteBaseUrl(SUBMARINE_KEY)).toBeUndefined();

    connectivity.__emit('connectivityChanged', true);
    await flush();

    expect(mockGetSetup).toHaveBeenCalledTimes(2);
    expect(service.getRemoteBaseUrl(SUBMARINE_KEY)).toBe('https://indra.test/v2');
    expect(onSetup).toHaveBeenCalledTimes(2);
  });

  it('arms one connectivity listener however many fetches fail, and drops it once one succeeds', async () => {
    const { service, connectivity } = load();
    mockGetSetup.mockRejectedValue(new Error('down'));

    await service.fetchRemoteSetup();
    await service.fetchRemoteSetup();
    expect(connectivity.__listeners('connectivityChanged')).toBe(1);

    mockGetSetup.mockResolvedValue(CONFIG);
    connectivity.__emit('connectivityChanged', true);
    await flush();

    expect(connectivity.__listeners('connectivityChanged')).toBe(0);
  });

  it('ignores connectivity going away', async () => {
    const { service, connectivity } = load();
    mockGetSetup.mockRejectedValue(new Error('down'));
    await service.fetchRemoteSetup();

    connectivity.__emit('connectivityChanged', false);
    await flush();

    expect(mockGetSetup).toHaveBeenCalledTimes(1);
  });
});

describe('FeatureFlagsService.getRemoteBaseUrl', () => {
  it('hands back a host without its trailing slash, and nothing for a blank or non-string value', async () => {
    const { service } = load();
    mockGetSetup.mockResolvedValue({
      ...CONFIG,
      base_urls: { slash: 'https://indra.test/v2/', blank: '', number: 42 },
    });
    await service.fetchRemoteSetup();

    expect(service.getRemoteBaseUrl('slash')).toBe('https://indra.test/v2');
    expect(service.getRemoteBaseUrl('blank')).toBeUndefined();
    expect(service.getRemoteBaseUrl('number')).toBeUndefined();
    expect(service.getRemoteBaseUrl('absent')).toBeUndefined();
  });
});

describe('FeatureFlagsService keeps the last good config', () => {
  it('does not discard a loaded config when a later refresh fails', async () => {
    const { service } = load();
    mockGetSetup.mockResolvedValueOnce(CONFIG);
    await service.fetchRemoteSetup();
    expect(service.getRemoteBaseUrl(SUBMARINE_KEY)).toBe('https://indra.test/v2');

    mockGetSetup.mockRejectedValueOnce(new Error('Request timeout'));
    await service.fetchRemoteSetup();

    // The refresh failed; the host the app was already using is still there.
    expect(service.getRemoteBaseUrl(SUBMARINE_KEY)).toBe('https://indra.test/v2');
    expect(service.hasRemoteSetup()).toBe(true);
  });

  it('replaces the config only on a successful fetch', async () => {
    const { service } = load();
    mockGetSetup.mockResolvedValueOnce(CONFIG);
    await service.fetchRemoteSetup();

    mockGetSetup.mockResolvedValueOnce({
      ...CONFIG,
      base_urls: { [SUBMARINE_KEY]: 'https://moved.test/v2' },
    });
    await service.fetchRemoteSetup();

    expect(service.getRemoteBaseUrl(SUBMARINE_KEY)).toBe('https://moved.test/v2');
  });
});

describe('FeatureFlagsService retries on a timer while online', () => {
  /** The retry chain is async; let its microtasks run after the clock moves. */
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
  };

  it('tries again without waiting for a connectivity edge', async () => {
    const { service } = load();
    mockGetSetup.mockRejectedValueOnce(new Error('Request timeout'));

    await service.fetchRemoteSetup();
    expect(mockGetSetup).toHaveBeenCalledTimes(1);

    // A stable network never fires connectivityChanged. The timer is the only
    // thing that can bring Lightning back, so it has to exist.
    mockGetSetup.mockResolvedValueOnce(CONFIG);
    jest.advanceTimersByTime(60_000);
    await settle();

    expect(mockGetSetup).toHaveBeenCalledTimes(2);
    expect(service.getRemoteBaseUrl(SUBMARINE_KEY)).toBe('https://indra.test/v2');
  });

  it('stops the timer once a fetch succeeds', async () => {
    const { service } = load();
    mockGetSetup.mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(CONFIG);

    await service.fetchRemoteSetup();
    jest.advanceTimersByTime(60_000);
    await settle();
    expect(mockGetSetup).toHaveBeenCalledTimes(2);

    jest.advanceTimersByTime(10 * 60_000);
    await settle();
    expect(mockGetSetup).toHaveBeenCalledTimes(2);
  });
});
