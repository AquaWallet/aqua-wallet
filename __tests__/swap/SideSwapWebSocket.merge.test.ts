// Isolate the unit from the native connectivity stack (@react-native-community/netinfo) — the merge
// logic under test never touches connectivity.
jest.mock('../../src/services/connectivity/ConnectivityService', () => ({
  connectivityService: { on: jest.fn(), off: jest.fn(), emit: jest.fn() },
}));

import { SideSwapWebSocket } from '../../src/services/swap/sideswap/SideSwapWebSocket';
import type { ServerStatusResult } from '../../src/services/swap/sideswap/SideSwapTypes';

const baseStatus: ServerStatusResult = {
  elements_fee_rate: 0.1,
  min_peg_in_amount: 1000,
  min_peg_out_amount: 1000,
  server_fee_percent_peg_in: 0.1,
  server_fee_percent_peg_out: 0.1,
};

/** Feed a raw notification (no id) through the socket's message handler. */
const notify = (ws: SideSwapWebSocket, method: string, params: unknown): void =>
  (ws as unknown as { handleMessage: (e: { data: unknown }) => void }).handleMessage({
    data: JSON.stringify({ method, params }),
  });

const collectEmitted = (ws: SideSwapWebSocket): ServerStatusResult[] => {
  const emitted: ServerStatusResult[] = [];
  ws.on('serverStatus', s => emitted.push(s));
  return emitted;
};

describe('SideSwapWebSocket peg-balance merge', () => {
  it('overlays subscribed_value balances onto the base server_status, preserving base fields', () => {
    const ws = new SideSwapWebSocket();
    const emitted = collectEmitted(ws);

    notify(ws, 'server_status', baseStatus);
    notify(ws, 'subscribed_value', {
      value: {
        PegInWalletBalance: { available: 5000 },
        PegOutWalletBalance: { available: 8000 },
      },
    });

    const last = emitted[emitted.length - 1];
    expect(last.PegInWalletBalance).toBe(5000);
    expect(last.PegOutWalletBalance).toBe(8000);
    expect(last.min_peg_in_amount).toBe(1000); // base field intact
  });

  it('preserves peg balances across a later balance-less server_status push', () => {
    const ws = new SideSwapWebSocket();
    const emitted = collectEmitted(ws);

    notify(ws, 'server_status', baseStatus);
    notify(ws, 'subscribed_value', { value: { PegInWalletBalance: { available: 5000 } } });
    notify(ws, 'server_status', { ...baseStatus, server_fee_percent_peg_in: 0.2 });

    const last = emitted[emitted.length - 1];
    expect(last.PegInWalletBalance).toBe(5000); // survived the wholesale push
    expect(last.server_fee_percent_peg_in).toBe(0.2); // fresh base applied
  });

  it('treats a both-null subscribed_value as a no-op (no emit)', () => {
    const ws = new SideSwapWebSocket();
    notify(ws, 'server_status', baseStatus);
    const emitted = collectEmitted(ws);

    notify(ws, 'subscribed_value', { value: {} });

    expect(emitted).toHaveLength(0);
  });

  it('does not emit a base-less partial, but overlays retroactively once a base arrives', () => {
    const ws = new SideSwapWebSocket();
    const emitted = collectEmitted(ws);

    notify(ws, 'subscribed_value', { value: { PegInWalletBalance: { available: 5000 } } });
    expect(emitted).toHaveLength(0); // stored, not emitted

    notify(ws, 'server_status', baseStatus);
    expect(emitted).toHaveLength(1);
    expect(emitted[0].PegInWalletBalance).toBe(5000); // overlaid retroactively
  });
});

describe('SideSwapWebSocket fire-and-forget acks', () => {
  it('consumes RPC acks for fire-and-forget ids without treating them as orphan responses', () => {
    const ws = new SideSwapWebSocket();
    const internal = ws as unknown as {
      fireAndForgetIds: Set<number>;
      handleResponse: (response: { id: number; result?: unknown }) => void;
    };

    internal.fireAndForgetIds.add(53);
    internal.handleResponse({ id: 53, result: null });

    expect(internal.fireAndForgetIds.has(53)).toBe(false);
  });
});
