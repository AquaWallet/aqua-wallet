jest.mock('../../src/services/connectivity/ConnectivityService', () => ({
  connectivityService: { on: jest.fn(), off: jest.fn(), getIsConnected: () => true },
}));

import { SideSwapWebSocket } from '../../src/services/swap/sideswap/SideSwapWebSocket';
import { logger } from '../../src/utils/logger';
import { FakeWebSocket, installFakeWebSocket } from './fakeWebSocket.helper';

const VALUE_BF = 'aa11'.repeat(16);
const PSET = 'cHNldP8secretpset';

let restore: () => void;
let ws: SideSwapWebSocket;

const lastSentId = (): number =>
  (JSON.parse(FakeWebSocket.last.sent[FakeWebSocket.last.sent.length - 1]) as { id: number }).id;

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  restore = installFakeWebSocket();
  ws = new SideSwapWebSocket();
  logger.clearHistory();
});

afterEach(() => {
  ws.destroy();
  restore();
  jest.restoreAllMocks();
  jest.clearAllTimers();
  jest.useRealTimers();
});

it('keeps SideSwap market payloads out of the log', async () => {
  const connected = ws.connect();
  FakeWebSocket.last.open();
  FakeWebSocket.last.deliver({ id: lastSentId(), method: 'login_client', result: {} });
  await connected;

  const quote = ws.callMarket('start_quotes', { utxos: [{ value_bf: VALUE_BF }] });
  const id = lastSentId();
  FakeWebSocket.last.deliver({ id, method: 'market', result: { start_quotes: { pset: PSET } } });
  await quote;
  FakeWebSocket.last.deliver({ method: 'market', params: { quote: { pset: PSET } } });

  const text = logger.getHistory();
  expect(text).not.toContain(VALUE_BF);
  expect(text).not.toContain(PSET);
});
