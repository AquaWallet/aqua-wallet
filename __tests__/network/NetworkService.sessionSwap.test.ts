import { GdkNetworkName, type GdkNotification } from '../../src/services/gdk/models/GdkConfig';
import { NetworkService } from '../../src/services/network/NetworkService';
import type { GdkService } from '../../src/services/gdk/GdkService';

jest.mock('../../src/services/gdk/GdkService', () => ({ GdkService: jest.fn() }));
jest.mock('../../src/services/lwk', () => ({ lwkService: { isReady: jest.fn(() => false) } }));

describe('NetworkService session swap', () => {
  it('keeps one subscription and its listeners across destroy()', async () => {
    const subscribers = new Set<(notification: GdkNotification) => void>();
    const deliver = (notification: GdkNotification) => subscribers.forEach(cb => cb(notification));
    const gdk = {
      subscribeToNotifications: jest.fn((cb: (notification: GdkNotification) => void) => {
        subscribers.add(cb);
        return { remove: () => subscribers.delete(cb) };
      }),
      createSession: jest.fn().mockResolvedValueOnce('wallet-a').mockResolvedValueOnce('wallet-b'),
      destroySession: jest.fn(),
    } as unknown as GdkService;

    const network = new NetworkService(gdk, GdkNetworkName.LIQUID_MAINNET);
    const onBlock = jest.fn();
    network.on('block', onBlock);
    await network.createSession();
    await network.destroy();
    await network.createSession();

    deliver({ sessionId: 'wallet-a', event: 'block', block: { block_height: 1 } });
    deliver({ sessionId: 'wallet-b', event: 'block', block: { block_height: 2 } });

    expect(onBlock).toHaveBeenCalledTimes(1);
    expect(onBlock).toHaveBeenCalledWith({ block_height: 2 });
    expect(gdk.subscribeToNotifications).toHaveBeenCalledTimes(1);
  });
});
