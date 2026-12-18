import NetInfo from '@react-native-community/netinfo';
import * as Keychain from 'react-native-keychain';
import { connectivityService } from '../../src/services/connectivity/ConnectivityService';
import { lwkService } from '../../src/services/lwk/LwkService';
import { logger } from '../../src/utils/logger';

const netInfo = NetInfo as unknown as { __emit(state: object): void };
const keychain = Keychain as unknown as { __failNextReadWith(error: Error): void };

afterEach(() => {
  jest.restoreAllMocks();
});

describe('logger silence', () => {
  it.each(['SetupProbe', 'electrum-liquid', 'LnSwapClient:submarine'])(
    'drops a logger line tagged %s and still prints plain console output',
    tag => {
      const print = jest.spyOn(globalThis.__kitConsole, 'log').mockImplementation(() => undefined);

      logger.log(tag, 'captured line', { id: 1 });
      console.log('plain console output');

      expect(print).toHaveBeenCalledTimes(1);
      expect(print).toHaveBeenCalledWith('plain console output');
    },
  );
});

describe('network guard', () => {
  let outcomeBeforeAnyTest: Promise<string>;

  beforeAll(() => {
    outcomeBeforeAnyTest = fetch('https://example.invalid/early').then(
      () => 'answered',
      (error: Error) => error.message,
    );
    globalThis.fetch = jest.fn();
  });

  it('rejects traffic from a beforeAll, from a test, and replaces a beforeAll stub', async () => {
    await expect(outcomeBeforeAnyTest).resolves.toBe(
      'Unexpected network call: https://example.invalid/early',
    );
    await expect(fetch('https://example.invalid/rates')).rejects.toThrow(
      'Unexpected network call: https://example.invalid/rates',
    );
    expect(() => new WebSocket('wss://example.invalid/socket')).toThrow(
      'Unexpected WebSocket: wss://example.invalid/socket',
    );
  });
});

describe('keychain mock', () => {
  it('stores credentials per service and fails one read on request', async () => {
    await Keychain.setGenericPassword('mnemonic', 'secret words', { service: 'svc.a' });
    keychain.__failNextReadWith(new Error('Keystore unavailable'));

    await expect(Keychain.getGenericPassword({ service: 'svc.a' })).rejects.toThrow(
      'Keystore unavailable',
    );
    await expect(Keychain.getGenericPassword({ service: 'svc.a' })).resolves.toMatchObject({
      username: 'mnemonic',
      password: 'secret words',
    });
    await expect(Keychain.getGenericPassword({ service: 'svc.b' })).resolves.toBe(false);
  });

  it('starts the next test with an empty keychain', async () => {
    await expect(Keychain.hasGenericPassword({ service: 'svc.a' })).resolves.toBe(false);
  });

  it('lets a test override a shared function for its own duration', async () => {
    (Keychain.getGenericPassword as jest.Mock).mockRejectedValue(new Error('keychain locked'));
    await expect(Keychain.getGenericPassword({ service: 'svc.a' })).rejects.toThrow(
      'keychain locked',
    );
  });

  it('gives the next test the default implementation back', async () => {
    await expect(Keychain.getGenericPassword({ service: 'svc.a' })).resolves.toBe(false);
  });
});

it('stands in for the native modules that cannot load under the preset', async () => {
  connectivityService.start();
  await Promise.resolve();
  expect(connectivityService.getIsConnected()).toBe(true);

  netInfo.__emit({ type: 'none', isConnected: false, isInternetReachable: false, details: null });

  expect(connectivityService.getIsConnected()).toBe(false);
  expect(lwkService.isReady()).toBe(false);
  connectivityService.stop();
});
