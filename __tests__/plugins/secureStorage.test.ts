import * as Keychain from 'react-native-keychain';
import { Platform } from 'react-native';
import { secureStorage } from '../../src/services/storage/SecureStorageService';
import { StorageError, StorageErrorType } from '../../src/services/storage/types';
import { PluginRegistry } from '../../src/plugins/PluginRegistry';
import type { AquaPluginContext, PluginHostContext } from '../../src/plugins/PluginContext';
import { logger } from '../../src/utils/logger';

const sms = secureStorage.forPlugin('sms4sats');

afterEach(() => jest.restoreAllMocks());

it('reads existing v2 records without moving or rewriting their credentials', async () => {
  await Keychain.setGenericPassword('sms4sats', 'existing-order', {
    service: 'com.aquawallet.sms4sats.v2.wallet-a.order%3Aone',
  });
  jest.mocked(Keychain.setGenericPassword).mockClear();
  expect(await sms.get('wallet-a', 'order:one')).toBe('existing-order');
  expect(Keychain.setGenericPassword).not.toHaveBeenCalled();
});

it('isolates plugins, wallets and delimiter-containing identifiers', async () => {
  const other = secureStorage.forPlugin('other');
  await sms.save('wallet-a', 'order:one', 'sms-a');
  await sms.save('wallet-a.child', 'order:one', 'sms-child');
  await sms.save('wallet-b', 'order:one', 'sms-b');
  await other.save('wallet-a', 'order:one', 'other-a');
  await sms.save('wallet-a', '../other.v2.wallet-b.order:one', 'literal-key');
  expect(await sms.get('wallet-a', 'order:one')).toBe('sms-a');
  expect(await sms.get('wallet-b', 'order:one')).toBe('sms-b');
  expect(await sms.get('wallet-a.child', 'order:one')).toBe('sms-child');
  expect(await other.get('wallet-a', 'order:one')).toBe('other-a');
});

it.each(['ios', 'android'] as const)(
  'purges plugin records without authentication prompts on %s, preserving other scopes',
  async platform => {
    jest.replaceProperty(Platform, 'OS', platform);
    const other = secureStorage.forPlugin('removedplugin');
    await sms.save('wallet-a', 'orphan', 'sms-a');
    await other.save('wallet-a', 'checkout', 'other-a');
    await sms.save('wallet-b', 'orphan', 'sms-b');
    await sms.save('wallet-a.child', 'orphan', 'sms-child');
    await secureStorage.save('walletMnemonic_wallet-a', 'core-secret');
    await secureStorage.save('v2.wallet-a.reserved', 'core-reserved');
    await secureStorage.deletePluginWalletData('wallet-a');
    expect(Keychain.getAllGenericPasswordServices).toHaveBeenCalledWith({ skipUIAuth: true });
    expect(await sms.get('wallet-a', 'orphan')).toBeNull();
    expect(await other.get('wallet-a', 'checkout')).toBeNull();
    expect(await sms.get('wallet-b', 'orphan')).toBe('sms-b');
    expect(await sms.get('wallet-a.child', 'orphan')).toBe('sms-child');
    expect(await secureStorage.get('walletMnemonic_wallet-a')).toBe('core-secret');
    expect(await secureStorage.get('v2.wallet-a.reserved')).toBe('core-reserved');
  },
);

it('uses core Android encryption policy without adding plugin diagnostics', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  logger.clearHistory();
  await sms.save('wallet-a', 'private-key-name', 'private-value');
  expect(await sms.get('wallet-a', 'private-key-name')).toBe('private-value');
  expect(Keychain.setGenericPassword).toHaveBeenCalledWith(
    'private-key-name',
    'private-value',
    expect.objectContaining({
      accessible: Keychain.ACCESSIBLE.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      storage: Keychain.STORAGE_TYPE.AES_GCM_NO_AUTH,
    }),
  );
  expect(JSON.stringify(logger.getEntries())).not.toMatch(/private-key-name|private-value/);
});

it('fails with core StorageError when a native write is not confirmed', async () => {
  jest.mocked(Keychain.setGenericPassword).mockResolvedValueOnce(false);
  await expect(sms.save('wallet-a', 'order', 'secret')).rejects.toMatchObject({
    type: StorageErrorType.WRITE_ERROR,
  });
  expect(await sms.get('wallet-a', 'order')).toBeNull();
});

it('propagates read errors instead of treating inaccessible records as missing', async () => {
  jest.mocked(Keychain.getGenericPassword).mockRejectedValueOnce(new Error('device locked'));
  await expect(sms.get('wallet-a', 'order')).rejects.toBeInstanceOf(StorageError);
});

it('keeps a failed purge retryable and verifies unconfirmed native deletion', async () => {
  await sms.save('wallet-a', 'order', 'secret');
  jest.mocked(Keychain.resetGenericPassword).mockResolvedValueOnce(false);
  await expect(secureStorage.deletePluginWalletData('wallet-a')).rejects.toMatchObject({
    type: StorageErrorType.DELETE_ERROR,
  });
  expect(await sms.get('wallet-a', 'order')).toBe('secret');
  await secureStorage.deletePluginWalletData('wallet-a');
  expect(await sms.get('wallet-a', 'order')).toBeNull();
  await expect(sms.delete('wallet-a', 'order')).resolves.toBeUndefined();
});

it('propagates namespace enumeration failure', async () => {
  jest
    .mocked(Keychain.getAllGenericPasswordServices)
    .mockRejectedValueOnce(new Error('device locked'));
  await expect(secureStorage.deletePluginWalletData('wallet-a')).rejects.toMatchObject({
    type: StorageErrorType.DELETE_ERROR,
  });
});

it('binds each registered plugin to its own secure storage', async () => {
  const registry = new PluginRegistry();
  const contexts: AquaPluginContext[] = [];
  registry.configure(() => ({ database: {} } as PluginHostContext));
  for (const id of ['first', 'second'])
    registry.register({
      id,
      name: id,
      version: '1',
      onInitialize(context) {
        contexts.push(context);
      },
    });
  await registry.initializeAll();
  await contexts[0].secureStorage.save('wallet-a', 'token', 'first-token');
  expect(await contexts[0].secureStorage.get('wallet-a', 'token')).toBe('first-token');
  expect(await contexts[1].secureStorage.get('wallet-a', 'token')).toBeNull();
});

it.each(['', 'other.plugin', 'app'])('rejects unsafe or reserved plugin scope %p', pluginId => {
  expect(() => secureStorage.forPlugin(pluginId)).toThrow(StorageError);
});

it('rejects empty wallet and record identifiers without touching native storage', async () => {
  await expect(sms.save('', 'key', 'value')).rejects.toBeInstanceOf(StorageError);
  await expect(sms.get('wallet-a', ' ')).rejects.toBeInstanceOf(StorageError);
  expect(Keychain.setGenericPassword).not.toHaveBeenCalled();
  expect(Keychain.getGenericPassword).not.toHaveBeenCalled();
});
