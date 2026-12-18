type ConsoleMethod = 'log' | 'debug' | 'warn' | 'error';

declare global {
  var __kitConsole: Record<ConsoleMethod, (...args: unknown[]) => void>;
  var __keychainMock: { __reset(): void } | undefined;
}

const LOGGER_LINE = /^\[[^\]]*\] \[[^\]]+\]/;
const CONSOLE_METHODS: ConsoleMethod[] = ['log', 'debug', 'warn', 'error'];

globalThis.__kitConsole = {
  log: console.log,
  debug: console.debug,
  warn: console.warn,
  error: console.error,
};

function requestUrl(input: unknown): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  if (input !== null && typeof input === 'object' && 'url' in input) return String(input.url);
  return String(input);
}

class UnexpectedWebSocket {
  constructor(url: unknown) {
    throw new Error(`Unexpected WebSocket: ${requestUrl(url)}`);
  }
}

function installNetworkGuard(): void {
  globalThis.fetch = ((input: unknown) =>
    Promise.reject(new Error(`Unexpected network call: ${requestUrl(input)}`))) as typeof fetch;
  globalThis.WebSocket = UnexpectedWebSocket as unknown as typeof WebSocket;
}

for (const method of CONSOLE_METHODS) {
  console[method] = (...args: unknown[]) => {
    if (typeof args[0] === 'string' && LOGGER_LINE.test(args[0])) return;
    globalThis.__kitConsole[method](...args);
  };
}

installNetworkGuard();

beforeEach(installNetworkGuard);

afterEach(() => {
  installNetworkGuard();
  // Only a suite that loaded the keychain mock has one to reset; requiring it here would also
  // load react-native-keychain's real enums into suites that mock react-native without them.
  globalThis.__keychainMock?.__reset();
});

export {};
