import { secureStorage } from '../../../src/services/storage/SecureStorageService';
import * as Keychain from 'react-native-keychain';
import { databaseService } from '../../../src/services/database';
import { pluginDatabase as db } from '../../kit/fakes/pluginDatabase';
import { Sms4SatsStorage } from '../../../src/plugins/sms4sats/storage';
import { SMS4SATS_TABLE, SMS4SATS_CREATE_STATEMENTS } from '../../../src/plugins/sms4sats/schema';
import { sms4SatsOrder as order } from '../../kit/models';

const repository = new Sms4SatsStorage(db, secureStorage.forPlugin('sms4sats'));

describe('SMS4Sats v2 index and secure orders (real SQL)', () => {
  beforeAll(async () => {
    await databaseService.initialize();
    await databaseService.mutate([SMS4SATS_TABLE], async tx => {
      for (const statement of SMS4SATS_CREATE_STATEMENTS) tx.execute(statement);
    });
  });
  beforeEach(async () => {
    await databaseService.mutate([SMS4SATS_TABLE], async tx => {
      tx.execute(`DELETE FROM ${SMS4SATS_TABLE}`);
    });
  });
  it('starts empty and restores new bearer-token orders with their SMS details', async () => {
    expect(await repository.load('wallet-a')).toEqual([]);
    const value = order('waiting_for_sms');
    value.snapshot.phoneNumber = '+123456789';
    value.snapshot.countryName = 'Argentina';
    value.snapshot.countryCallingCode = '+54';
    value.snapshot.countryIsoCode = 'AR';
    value.snapshot.messages = [{ id: 'sms-1', code: '001234' }];
    await repository.save(value);
    expect(await repository.load('wallet-a')).toEqual([value]);
    const [row] = await db.select(SMS4SATS_TABLE);
    expect(Object.keys(row).sort()).toEqual([
      'created_at',
      'id',
      'order_id',
      'updated_at',
      'wallet_id',
    ]);
    expect(JSON.stringify(row)).not.toMatch(
      /private-token|private-invoice|001234|123456789|Argentina|\+54/,
    );
  });
  it.each(['rejected', 'unconfirmed'])(
    'does not index an order after a %s secure write',
    async failure => {
      if (failure === 'rejected')
        jest.mocked(Keychain.setGenericPassword).mockRejectedValueOnce(new Error('device locked'));
      else jest.mocked(Keychain.setGenericPassword).mockResolvedValueOnce(false);
      await expect(repository.save(order())).rejects.toThrow();
      expect(await db.select(SMS4SATS_TABLE)).toEqual([]);
    },
  );

  it('refuses credentials belonging to another wallet while retaining the index', async () => {
    const value = order();
    await repository.save(value);
    await secureStorage
      .forPlugin('sms4sats')
      .save(
        value.walletId,
        'order:' + value.orderId,
        JSON.stringify({ ...value, walletId: 'wallet-b' }),
      );
    expect(await repository.load(value.walletId)).toEqual([]);
    expect(repository.unreadableOrderIds).toEqual([value.orderId]);
    expect(await db.select(SMS4SATS_TABLE)).toHaveLength(1);
  });

  it.each([
    { paymentRetrySwapId: '' },
    { paymentRetrySwapId: 123 },
    { paymentNeedsNewInvoice: 'false' },
  ])('quarantines malformed persisted payment recovery state: %p', async invalid => {
    const value = order();
    await repository.save(value);
    await secureStorage
      .forPlugin('sms4sats')
      .save(value.walletId, 'order:' + value.orderId, JSON.stringify({ ...value, ...invalid }));
    expect(await repository.load(value.walletId)).toEqual([]);
    expect(repository.unreadableOrderIds).toEqual([value.orderId]);
  });

  it('updates one index row while preserving its creation timestamp', async () => {
    const value = order();
    await repository.save(value);
    const [before] = await db.select(SMS4SATS_TABLE);
    await repository.save({
      ...value,
      paymentStarted: true,
      snapshot: { ...value.snapshot, status: 'paid' },
    });
    const rows = await db.select(SMS4SATS_TABLE);
    expect(rows).toHaveLength(1);
    expect(rows[0].created_at).toBe(before.created_at);
    expect((await repository.load(value.walletId))[0].paymentStarted).toBe(true);
  });
  it('isolates order history and checkout intents by wallet', async () => {
    const a = order();
    const b = {
      ...order(),
      orderId: 'order-2',
      walletId: 'wallet-b',
      snapshot: { ...order().snapshot, orderId: 'order-2' },
    };
    await repository.save(a);
    await repository.save(b);
    expect(await repository.load('wallet-a')).toEqual([a]);
    expect(await repository.load('wallet-b')).toEqual([b]);
    const intent = {
      idempotencyKey: '17165eb7-d770-4a21-abd4-90295ac15252',
      country: a.country,
      service: a.service,
    };
    await repository.saveIntent('wallet-a', intent);
    expect(await repository.loadIntent('wallet-a')).toEqual(intent);
    expect(await repository.loadIntent('wallet-b')).toBeNull();
    await repository.clearIntent('wallet-a');
    expect(await repository.loadIntent('wallet-a')).toBeNull();
  });
  it('deletes only the selected completed order and its secure payload', async () => {
    const a = order('completed');
    const b = {
      ...order(),
      orderId: 'order-2',
      snapshot: { ...order().snapshot, orderId: 'order-2' },
    };
    await repository.save(a);
    await repository.save(b);
    await repository.delete(a);
    expect(await repository.load('wallet-a')).toEqual([b]);
    expect(
      await Keychain.getGenericPassword({
        service: 'com.aquawallet.sms4sats.v2.wallet-a.order%3Aorder-1',
      }),
    ).toBe(false);
  });
  it.each(['missing', 'malformed', 'inconsistent', 'unreadable'])(
    'isolates a %s secure record and retains the other orders',
    async failure => {
      const a = order();
      const b = {
        ...order(),
        orderId: 'order-2',
        snapshot: { ...order().snapshot, orderId: 'order-2' },
      };
      await repository.save(a);
      await repository.save(b);
      const key = { service: 'com.aquawallet.sms4sats.v2.wallet-a.order%3Aorder-1' };
      if (failure === 'missing') await Keychain.resetGenericPassword(key);
      if (failure === 'malformed') await Keychain.setGenericPassword('sms4sats', '{broken', key);
      if (failure === 'inconsistent')
        await Keychain.setGenericPassword(
          'sms4sats',
          JSON.stringify({ ...a, priceSats: 999 }),
          key,
        );
      if (failure === 'unreadable') {
        const read = Keychain.getGenericPassword;
        const original = jest.mocked(read).getMockImplementation()!;
        jest.mocked(read).mockImplementation(async options => {
          if (options?.service === key.service) throw new Error('Keychain locked');
          return original(options);
        });
      }
      expect(await repository.load(a.walletId)).toEqual([b]);
      expect(await db.select(SMS4SATS_TABLE)).toHaveLength(2);
      if (failure === 'unreadable') jest.mocked(Keychain.getGenericPassword).mockReset();
    },
  );
  it('rejects inconsistent snapshots before overwriting a readable order', async () => {
    const value = order();
    await repository.save(value);
    await expect(
      repository.save({ ...value, snapshot: { ...value.snapshot, priceSats: 999 } }),
    ).rejects.toThrow();
    expect(await repository.load(value.walletId)).toEqual([value]);
  });
  it('purges only the deleted wallet namespace including intents and orphaned secure records', async () => {
    const a = order();
    await repository.save(a);
    await repository.saveIntent(a.walletId, {
      idempotencyKey: '17165eb7-d770-4a21-abd4-90295ac15252',
      country: a.country,
      service: a.service,
    });
    await Keychain.setGenericPassword('sms4sats', 'orphan', {
      service: 'com.aquawallet.sms4sats.v2.wallet-a.order%3Aorphan',
    });
    await Keychain.setGenericPassword('sms4sats', 'keep', {
      service: 'com.aquawallet.sms4sats.v2.wallet-b.checkout',
    });
    await secureStorage.deletePluginWalletData(a.walletId);
    expect(await repository.loadIntent(a.walletId)).toBeNull();
    expect(await Keychain.getAllGenericPasswordServices()).toEqual([
      'com.aquawallet.sms4sats.v2.wallet-b.checkout',
    ]);
  });
});
