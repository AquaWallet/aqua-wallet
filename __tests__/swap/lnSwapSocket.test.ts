/**
 * LnSwapSocket lifecycle Tests
 *
 * The connection rules the status socket has to keep: connect() always settles,
 * a replaced socket cannot write to the state of the one that replaced it, and
 * an open connection replays the swap ids that were subscribed while it was down.
 */

jest.mock('../../src/services/connectivity/ConnectivityService', () => ({
  connectivityService: { on: jest.fn(), off: jest.fn(), getIsConnected: () => true },
}));

// The configured host is a variable, so a test can make it arrive late or move.
let mockWsUrl: string | undefined = 'wss://example.test/v2/ws';
jest.mock('../../src/services/swap/lightning/lnSwapHosts', () => ({
  getLnSwapWsUrl: () => mockWsUrl,
}));

// Stands in for the setup-config observable the socket follows.
const mockConfigObservers = new Set<() => void>();
jest.mock('../../src/services/settings/FeatureFlagsService', () => ({
  featureFlagsService: {
    subscribeRemoteSetup: (observer: () => void) => {
      mockConfigObservers.add(observer);
      return () => mockConfigObservers.delete(observer);
    },
  },
}));

import { LnSwapSocket } from '../../src/services/swap/lightning/LnSwapSocket';
import { FakeWebSocket, installFakeWebSocket } from './fakeWebSocket.helper';

let restore: () => void;
const opened: LnSwapSocket[] = [];

/** Every socket a test builds is torn down, so no keepalive interval outlives it. */
const socket = (): LnSwapSocket => {
  const ws = new LnSwapSocket();
  opened.push(ws);
  return ws;
};

/** A setup config was (re)fetched: whatever the hosts are now, the socket has to follow. */
const configChanged = (): void => {
  mockConfigObservers.forEach(observer => observer());
};

beforeEach(() => {
  jest.useFakeTimers();
  restore = installFakeWebSocket();
  mockWsUrl = 'wss://example.test/v2/ws';
  mockConfigObservers.clear();
});

afterEach(() => {
  while (opened.length) opened.pop()?.destroy();
  restore();
  jest.clearAllTimers();
  jest.useRealTimers();
});

describe('LnSwapSocket connect settlement', () => {
  it('resolves once the socket opens', async () => {
    const ws = socket();
    const connected = ws.connect();

    FakeWebSocket.last.open();

    await expect(connected).resolves.toBeUndefined();
    expect(ws.isConnected).toBe(true);
  });

  it('rejects when the socket closes before it ever opened', async () => {
    const ws = socket();
    const connected = ws.connect();

    // No open event: the host refused, or the network dropped mid-handshake.
    FakeWebSocket.last.drop();

    await expect(connected).rejects.toThrow('closed before it opened');
    expect(ws.isConnected).toBe(false);
  });

  it('rejects on a socket error', async () => {
    const ws = socket();
    const connected = ws.connect();

    FakeWebSocket.last.fail();

    await expect(connected).rejects.toThrow('WebSocket connection error');
  });

  it('settles when the attempt is superseded, without waiting for the socket to say so', async () => {
    const ws = socket();
    const connected = ws.connect();

    ws.disconnect(); // closes the socket and makes its callbacks stale

    await expect(connected).rejects.toThrow('superseded');
  });

  it('closes a superseded socket that opens late, as Android lets it', async () => {
    const ws = socket();
    const connected = ws.connect();
    const stale = FakeWebSocket.last;
    ws.disconnect();
    await expect(connected).rejects.toThrow();
    expect(stale.closeCalls).toBe(1);

    // The close above was issued mid-handshake, which Android drops.
    stale.open();

    expect(stale.closeCalls).toBe(2);
    expect(ws.isConnected).toBe(false);
  });
});

describe('LnSwapSocket generations', () => {
  it('ignores a superseded socket that closes after a new one is open', async () => {
    const ws = socket();

    const first = ws.connect();
    const stale = FakeWebSocket.last;
    ws.disconnect();
    await expect(first).rejects.toThrow();

    const second = ws.connect();
    FakeWebSocket.last.open();
    await second;
    expect(ws.isConnected).toBe(true);

    // The old socket finally notices it is gone. It must not touch live state.
    stale.drop();

    expect(ws.isConnected).toBe(true);
  });

  it('ignores frames from a superseded socket', async () => {
    const ws = socket();
    const updates: string[] = [];
    ws.on('statusUpdate', (id: string) => updates.push(id));

    const first = ws.connect();
    const stale = FakeWebSocket.last;
    ws.disconnect();
    await expect(first).rejects.toThrow();

    stale.deliver({ event: 'update', args: [{ id: 'swap-1', status: 'invoice.set' }] });

    expect(updates).toEqual([]);
  });
});

describe('LnSwapSocket reconnecting', () => {
  it('opens a new socket through the supervisor once an open one drops', async () => {
    const ws = socket();
    const connected = ws.connect();
    FakeWebSocket.last.open();
    await connected;

    FakeWebSocket.last.drop();
    expect(ws.isConnected).toBe(false);

    jest.advanceTimersByTime(1000);
    expect(FakeWebSocket.created).toHaveLength(2);
  });
});

describe('LnSwapSocket subscriptions', () => {
  it('replays the swaps subscribed while it was down, as one frame', async () => {
    const ws = socket();
    ws.subscribe('swap-1');
    ws.subscribe('swap-2');

    const connected = ws.connect();
    FakeWebSocket.last.open();
    await connected;

    expect(FakeWebSocket.last.sent).toHaveLength(1);
    expect(JSON.parse(FakeWebSocket.last.sent[0])).toEqual({
      op: 'subscribe',
      channel: 'swap.update',
      args: ['swap-1', 'swap-2'],
    });
  });

  it('emits a status update per swap in an update frame', async () => {
    const ws = socket();
    const seen: Array<{ id: string; status: string }> = [];
    ws.on('statusUpdate', (id: string, response: { status: string }) =>
      seen.push({ id, status: response.status }),
    );

    const connected = ws.connect();
    FakeWebSocket.last.open();
    await connected;

    FakeWebSocket.last.deliver({
      event: 'update',
      args: [
        { id: 'swap-1', status: 'invoice.pending' },
        { id: 'swap-2', status: 'transaction.claimed' },
      ],
    });

    expect(seen).toEqual([
      { id: 'swap-1', status: 'invoice.pending' },
      { id: 'swap-2', status: 'transaction.claimed' },
    ]);
  });
});


describe('LnSwapSocket frame handling', () => {
  it('acknowledges the subscription under the name the provider actually uses', async () => {
    const ws = socket();
    const connected = ws.connect();
    FakeWebSocket.last.open();
    await connected;

    // `subscribe` is what the provider sends; `subscribed` is the older shape.
    expect(() =>
      FakeWebSocket.last.deliver({ event: 'subscribe', channel: 'swap.update' }),
    ).not.toThrow();
    expect(() =>
      FakeWebSocket.last.deliver({ event: 'subscribed', channel: 'swap.update' }),
    ).not.toThrow();
  });

  it('does not fan out a frame that carries no event field', async () => {
    const ws = socket();
    const seen: string[] = [];
    ws.on('statusUpdate', (id: string) => seen.push(id));

    const connected = ws.connect();
    FakeWebSocket.last.open();
    await connected;

    // An error envelope, say.
    FakeWebSocket.last.deliver({ error: 'something the provider wanted to tell us' });

    expect(seen).toEqual([]);
  });
});
describe('LnSwapSocket following the configured host', () => {
  it('connects once a host arrives after connect() found none', async () => {
    mockWsUrl = undefined;
    const ws = socket();
    await ws.connect();
    expect(FakeWebSocket.created).toHaveLength(0);

    mockWsUrl = 'wss://late.test/v2/ws';
    configChanged();

    expect(FakeWebSocket.created).toHaveLength(1);
    expect(FakeWebSocket.last.url).toBe('wss://late.test/v2/ws');
  });

  it('moves to the new host when the configured one changes, keeping its subscriptions', async () => {
    const ws = socket();
    ws.subscribe('swap-1');
    const connected = ws.connect();
    FakeWebSocket.last.open();
    await connected;
    const first = FakeWebSocket.last;

    mockWsUrl = 'wss://moved.test/v2/ws';
    configChanged();

    expect(first.closed).toBe(true);
    expect(FakeWebSocket.created).toHaveLength(2);
    expect(FakeWebSocket.last.url).toBe('wss://moved.test/v2/ws');

    FakeWebSocket.last.open();
    expect(JSON.parse(FakeWebSocket.last.sent[0])).toMatchObject({
      op: 'subscribe',
      args: ['swap-1'],
    });
  });

  it('stays on a host the config re-announces unchanged', async () => {
    const ws = socket();
    const connected = ws.connect();
    FakeWebSocket.last.open();
    await connected;

    configChanged();

    expect(FakeWebSocket.created).toHaveLength(1);
    expect(ws.isConnected).toBe(true);
  });

  it('does not connect on a config change after disconnect()', async () => {
    mockWsUrl = undefined;
    const ws = socket();
    await ws.connect();
    ws.disconnect();

    mockWsUrl = 'wss://late.test/v2/ws';
    configChanged();

    expect(FakeWebSocket.created).toHaveLength(0);
  });

  it('keeps its socket when the config stops naming a host', async () => {
    const ws = socket();
    const connected = ws.connect();
    FakeWebSocket.last.open();
    await connected;

    mockWsUrl = undefined;
    configChanged();

    expect(ws.isConnected).toBe(true);
    expect(FakeWebSocket.last.closed).toBe(false);
  });
});

describe('LnSwapSocket before connect() is asked', () => {
  it('does not connect on a config change nobody asked it to follow', () => {
    mockWsUrl = undefined;
    socket();

    mockWsUrl = 'wss://early.test/v2/ws';
    configChanged();

    expect(FakeWebSocket.created).toHaveLength(0);
  });
});
