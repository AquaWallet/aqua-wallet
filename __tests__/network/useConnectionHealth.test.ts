import { act, renderHook } from '@testing-library/react-native';
import { GdkNetworkName, type GdkNotification } from '../../src/services/gdk/models/GdkConfig';
import type { GdkService } from '../../src/services/gdk/GdkService';
import { NetworkService } from '../../src/services/network/NetworkService';
import {
  UNHEALTHY_GRACE_MS,
  useConnectionHealth,
} from '../../src/services/connectivity/useConnectionHealth';
import { HealthStatus } from '../../src/services/connectivity/types';

// The native bridge throws at import without the AquaGdk module; GDK itself is the fake below.
jest.mock('../../src/services/gdk/NativeGdk', () => ({}));

type Session = 'liquid' | 'bitcoin';
type NetworkState = 'connected' | 'disconnected';
type Notify = (session: Session, state: NetworkState) => void;

async function setup({ connect }: { connect: (session: Session, notify: Notify) => Promise<void> }) {
  const subscribers = new Set<(notification: GdkNotification) => void>();
  const notify: Notify = (session, state) =>
    subscribers.forEach(cb =>
      cb({ sessionId: session, event: 'network', network: { current_state: state } }),
    );
  const gdk = {
    subscribeToNotifications: (cb: (notification: GdkNotification) => void) => {
      subscribers.add(cb);
      return { remove: () => subscribers.delete(cb) };
    },
    createSession: jest.fn().mockResolvedValueOnce('liquid').mockResolvedValueOnce('bitcoin'),
    connect: (session: Session) => connect(session, notify),
  } as unknown as GdkService;

  const liquid = new NetworkService(gdk, GdkNetworkName.LIQUID_MAINNET);
  const bitcoin = new NetworkService(gdk, GdkNetworkName.BITCOIN_MAINNET);
  const hook = await renderHook(() => useConnectionHealth(liquid, bitcoin));

  const gdkReports = (session: Session, state: NetworkState) =>
    act(() => {
      notify(session, state);
    });

  const start = async () => {
    await act(async () => {
      await liquid.createSession();
      await bitcoin.createSession();
      void liquid.connect();
      void bitcoin.connect();
    });
  };

  return { hook, start, gdkReports };
}

const advance = (ms: number) =>
  act(() => {
    jest.advanceTimersByTime(ms);
  });

describe('useConnectionHealth', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('stays healthy while the sessions have not reported, however long they take', async () => {
    const { hook, start } = await setup({ connect: () => new Promise(() => {}) });
    await start();

    await advance(5 * 60_000);

    expect(hook.result.current).toBe(HealthStatus.HEALTHY);
  });

  // GA_connect resolves even when the server is unreachable, reporting `disconnected` first.
  it('turns unhealthy once a connect that reported disconnected has lasted the whole grace period', async () => {
    const { hook, start } = await setup({
      connect: async (session, notify) => notify(session, 'disconnected'),
    });
    await start();

    await advance(UNHEALTHY_GRACE_MS - 1);
    expect(hook.result.current).toBe(HealthStatus.HEALTHY);

    await advance(1);
    expect(hook.result.current).toBe(HealthStatus.UNHEALTHY);
  });

  it.each<Session>(['liquid', 'bitcoin'])(
    'ignores a %s drop that recovers within the grace period',
    async session => {
      const { hook, start, gdkReports } = await setup({ connect: () => Promise.resolve() });
      await start();

      await gdkReports(session, 'disconnected');
      await advance(UNHEALTHY_GRACE_MS - 1);
      expect(hook.result.current).toBe(HealthStatus.HEALTHY);

      await gdkReports(session, 'connected');
      await advance(2 * UNHEALTHY_GRACE_MS);

      expect(hook.result.current).toBe(HealthStatus.HEALTHY);
    },
  );

  it.each<Session>(['liquid', 'bitcoin'])(
    'turns unhealthy when only %s stays down past the grace period, and healthy again on its recovery',
    async session => {
      const { hook, start, gdkReports } = await setup({ connect: () => Promise.resolve() });
      await start();

      await gdkReports(session, 'disconnected');
      await advance(UNHEALTHY_GRACE_MS);
      expect(hook.result.current).toBe(HealthStatus.UNHEALTHY);

      await gdkReports(session, 'connected');
      expect(hook.result.current).toBe(HealthStatus.HEALTHY);
    },
  );

  it('counts continuous downtime, not the total across flaps', async () => {
    const { hook, start, gdkReports } = await setup({ connect: () => Promise.resolve() });
    await start();

    await gdkReports('liquid', 'disconnected');
    await advance(UNHEALTHY_GRACE_MS - 1_000);
    await gdkReports('liquid', 'connected');
    await gdkReports('liquid', 'disconnected');
    await advance(UNHEALTHY_GRACE_MS - 1_000);
    expect(hook.result.current).toBe(HealthStatus.HEALTHY);

    await advance(1_000);
    expect(hook.result.current).toBe(HealthStatus.UNHEALTHY);
  });
});
