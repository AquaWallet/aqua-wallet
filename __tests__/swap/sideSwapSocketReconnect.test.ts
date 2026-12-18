/**
 * SideSwapWebSocket reconnect Tests
 *
 * The socket rides the shared reconnect policy and reports a spent budget as
 * `socketError`, never `error`: an unhandled 'error' event throws out of the
 * emitter.
 */

jest.mock('../../src/services/connectivity/ConnectivityService', () => ({
  connectivityService: {
    on: jest.fn(),
    off: jest.fn(),
    getIsConnected: () => true,
    isKnownOffline: () => false,
  },
}));

import { SideSwapWebSocket } from '../../src/services/swap/sideswap/SideSwapWebSocket';
import { WEBSOCKET_CONFIG } from '../../src/services/swap/sideswap/SideSwapConfig';
import { FakeWebSocket, installFakeWebSocket } from './fakeWebSocket.helper';

const { maxReconnectAttempts, reconnectDelayMaxMs } = WEBSOCKET_CONFIG;

let restore: () => void;
let ws: SideSwapWebSocket;

beforeEach(() => {
  jest.useFakeTimers();
  restore = installFakeWebSocket();
  ws = new SideSwapWebSocket();
});

afterEach(() => {
  ws.destroy();
  restore();
  jest.clearAllTimers();
  jest.useRealTimers();
});

describe('SideSwapWebSocket reconnecting', () => {
  it('rejects connect() when the socket closes before it opened', async () => {
    const connected = ws.connect();

    FakeWebSocket.last.drop();

    await expect(connected).rejects.toThrow('closed before it opened');
    expect(ws.isConnected).toBe(false);
  });

  it('reports a spent budget as socketError, never error, and keeps trying', () => {
    const errors: Error[] = [];
    ws.on('socketError', (error: Error) => errors.push(error));

    ws.connect().catch(() => undefined);
    for (let i = 0; i < maxReconnectAttempts; i++) {
      FakeWebSocket.last.drop();
      jest.advanceTimersByTime(reconnectDelayMaxMs);
    }
    expect(FakeWebSocket.created).toHaveLength(maxReconnectAttempts + 1);
    expect(errors).toEqual([]);

    // This close spends the budget. Nothing listens to 'error', so an
    // emit('error') here would throw out of drop().
    expect(() => FakeWebSocket.last.drop()).not.toThrow();
    expect(errors.map(error => error.message)).toEqual(['Failed to reconnect to SideSwap']);

    jest.advanceTimersByTime(reconnectDelayMaxMs);
    expect(FakeWebSocket.created).toHaveLength(maxReconnectAttempts + 2);
  });
});
