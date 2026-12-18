/**
 * ReconnectSupervisor Tests
 *
 * The reconnect policy both swap sockets carry: backoff schedule, attempt
 * budget, offline latch, and the two connectivity listeners. Driven entirely
 * through injected function props, so no socket and no real timers.
 */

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
      getIsConnected: () => mockOnline,
      __emit: (event: string, ...args: unknown[]) =>
        [...(handlers[event] ?? [])].forEach(h => h(...args)),
      __listeners: (event: string) => (handlers[event] ?? []).length,
    },
  };
});

import { ReconnectSupervisor } from '../../src/services/swap/transport/ReconnectSupervisor';
import { connectivityService } from '../../src/services/connectivity/ConnectivityService';

// `mock`-prefixed so the hoisted factory above may close over it.
let mockOnline = true;

const probe = connectivityService as unknown as {
  __emit: (event: string, ...args: unknown[]) => void;
  __listeners: (event: string) => number;
};

const schedule = { maxReconnectAttempts: 5, reconnectDelayMs: 1000, reconnectDelayMaxMs: 30_000 };

type Overrides = Partial<{
  isLive: () => boolean;
  wantsConnection: () => boolean;
  onBudgetSpent: () => void;
}>;

const make = (over: Overrides = {}) => {
  const connect = jest.fn(() => Promise.resolve());
  const supervisor = new ReconnectSupervisor({
    logTag: 'Test',
    schedule,
    isLive: over.isLive ?? (() => false),
    wantsConnection: over.wantsConnection ?? (() => true),
    connect,
    onBudgetSpent: over.onBudgetSpent,
  });
  return { supervisor, connect };
};

/** Five closes, each followed by its attempt: the whole budget. */
const spendBudget = (supervisor: ReconnectSupervisor): void => {
  for (let i = 0; i < schedule.maxReconnectAttempts; i++) {
    supervisor.scheduleReconnect();
    jest.advanceTimersByTime(schedule.reconnectDelayMaxMs);
  }
};

beforeEach(() => {
  jest.useFakeTimers();
  mockOnline = true;
});

afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

describe('ReconnectSupervisor backoff', () => {
  it('doubles the delay per attempt, caps it, and keeps knocking at the cap past the budget', () => {
    const { supervisor, connect } = make();
    const fired: number[] = [];

    for (let i = 0; i < 7; i++) {
      supervisor.scheduleReconnect();
      // Advance to just before the expected delay, then over it.
      const expected = Math.min(1000 * Math.pow(2, i), 30_000);
      jest.advanceTimersByTime(expected - 1);
      const before = connect.mock.calls.length;
      jest.advanceTimersByTime(1);
      if (connect.mock.calls.length > before) fired.push(expected);
    }

    expect(fired).toEqual([1000, 2000, 4000, 8000, 16_000, 30_000, 30_000]);
  });
});

describe('ReconnectSupervisor offline latch', () => {
  it('arms nothing while offline and retries once connectivity returns, after the settle delay', () => {
    mockOnline = false;
    const { supervisor, connect } = make();

    supervisor.scheduleReconnect();
    jest.advanceTimersByTime(60_000);
    expect(connect).not.toHaveBeenCalled();
    expect(supervisor.isWaitingForConnectivity).toBe(true);

    mockOnline = true;
    probe.__emit('connectivityChanged', true);
    expect(connect).not.toHaveBeenCalled(); // still settling

    jest.advanceTimersByTime(500);
    expect(connect).toHaveBeenCalledTimes(1);
    expect(supervisor.isWaitingForConnectivity).toBe(false);
  });

  it('also retries on a network interface appearing', () => {
    mockOnline = false;
    const { supervisor, connect } = make();
    supervisor.scheduleReconnect();

    probe.__emit('networkStateChanged', { hasNetworkInterface: true });
    jest.advanceTimersByTime(500);

    expect(connect).toHaveBeenCalledTimes(1);
  });

  it('ignores a connectivity event when it was not waiting for one', () => {
    const { supervisor, connect } = make();

    probe.__emit('connectivityChanged', true);
    jest.advanceTimersByTime(500);

    expect(connect).not.toHaveBeenCalled();
    expect(supervisor.isWaitingForConnectivity).toBe(false);
  });
});

describe('ReconnectSupervisor spent budget', () => {
  it('reports the spent budget once, and again only once a fresh budget is spent', () => {
    const onBudgetSpent = jest.fn();
    const { supervisor } = make({ onBudgetSpent });

    spendBudget(supervisor);
    expect(onBudgetSpent).not.toHaveBeenCalled();

    supervisor.scheduleReconnect();
    jest.advanceTimersByTime(30_000);
    supervisor.scheduleReconnect();
    expect(onBudgetSpent).toHaveBeenCalledTimes(1);

    supervisor.reset();
    spendBudget(supervisor);
    supervisor.scheduleReconnect();
    expect(onBudgetSpent).toHaveBeenCalledTimes(2);
  });

  it('parks on the connectivity latch too, and a flip starts the budget over', () => {
    const { supervisor, connect } = make();
    spendBudget(supervisor);
    expect(connect).toHaveBeenCalledTimes(5);

    supervisor.scheduleReconnect();
    expect(supervisor.isWaitingForConnectivity).toBe(true);

    probe.__emit('connectivityChanged', true);
    jest.advanceTimersByTime(500);
    expect(connect).toHaveBeenCalledTimes(6);
    // The attempt armed at the cap was dropped in favour of this one.
    jest.advanceTimersByTime(30_000);
    expect(connect).toHaveBeenCalledTimes(6);

    supervisor.scheduleReconnect();
    jest.advanceTimersByTime(1000);
    expect(connect).toHaveBeenCalledTimes(7);
  });

  it('starts the budget over once the owner reports a connection', () => {
    const { supervisor, connect } = make();
    spendBudget(supervisor);

    supervisor.reset();

    supervisor.scheduleReconnect();
    jest.advanceTimersByTime(1000);
    expect(connect).toHaveBeenCalledTimes(6);
  });
});

describe('ReconnectSupervisor reset and teardown', () => {
  it('reset() drops an armed attempt', () => {
    const { supervisor, connect } = make();
    supervisor.scheduleReconnect();

    supervisor.reset();
    jest.advanceTimersByTime(60_000);

    expect(connect).not.toHaveBeenCalled();
  });

  it('reset() drops the latch and the settle timer armed by connectivity', () => {
    mockOnline = false;
    const { supervisor, connect } = make();
    supervisor.scheduleReconnect();

    mockOnline = true;
    probe.__emit('connectivityChanged', true);
    supervisor.reset();
    jest.advanceTimersByTime(60_000);

    expect(connect).not.toHaveBeenCalled();
    expect(supervisor.isWaitingForConnectivity).toBe(false);
  });

  it('dispose() removes both connectivity listeners', () => {
    const before = probe.__listeners('connectivityChanged');
    const { supervisor } = make();
    expect(probe.__listeners('connectivityChanged')).toBe(before + 1);

    supervisor.dispose();
    expect(probe.__listeners('connectivityChanged')).toBe(before);
    expect(probe.__listeners('networkStateChanged')).toBe(before);
  });

  it('does not connect when the owner no longer wants a connection', () => {
    const { supervisor, connect } = make({ wantsConnection: () => false });

    supervisor.scheduleReconnect();
    jest.advanceTimersByTime(1000);

    expect(connect).not.toHaveBeenCalled();
  });

  it('does not connect when the owner is already live', () => {
    const { supervisor, connect } = make({ isLive: () => true });

    supervisor.scheduleReconnect();
    jest.advanceTimersByTime(1000);

    expect(connect).not.toHaveBeenCalled();
  });
});
