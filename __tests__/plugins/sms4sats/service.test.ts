import { secureStorage } from '../../../src/services/storage/SecureStorageService';
import * as Keychain from 'react-native-keychain';
import { t } from '../../../src/i18n';
import { Sms4SatsStorage } from '../../../src/plugins/sms4sats/storage';
import { databaseService } from '../../../src/services/database';
import { SMS4SATS_TABLE, SMS4SATS_CREATE_STATEMENTS } from '../../../src/plugins/sms4sats/schema';
import { pluginDatabase } from '../../kit/fakes/pluginDatabase';
import { Sms4SatsInternalService } from '../../../src/plugins/sms4sats/Sms4SatsInternalService';
import type { AquaPluginContext } from '../../../src/plugins/PluginContext';
import { Sms4SatsFlowState } from '../../../src/plugins/sms4sats/types';
import { sms4SatsSnapshot as snapshot, sms4SatsOrder as order } from '../../kit/models';
import { Sms4SatsHttpError } from '../../../src/plugins/sms4sats/api';

const mockApi = {
  getCountries: jest.fn(),
  getCatalog: jest.fn(),
  getQuote: jest.fn(),
  createOrder: jest.fn(),
  getOrder: jest.fn(),
  cancelOrder: jest.fn(),
};
const mockSave = jest.spyOn(Sms4SatsStorage.prototype, 'save');
const mockDelete = jest.spyOn(Sms4SatsStorage.prototype, 'delete');
const repository = new Sms4SatsStorage(pluginDatabase, secureStorage.forPlugin('sms4sats'));
function newService() {
  return new Sms4SatsInternalService(mockApi);
}

async function settle() {
  for (let n = 0; n < 100; n++) await Promise.resolve();
}

describe('SMS4Sats payment and recovery lifecycle', () => {
  let service: Sms4SatsInternalService;
  let wallet: string;
  let context: AquaPluginContext;
  beforeAll(async () => {
    await databaseService.initialize();
    await databaseService.mutate([SMS4SATS_TABLE], async tx => {
      for (const statement of SMS4SATS_CREATE_STATEMENTS) tx.execute(statement);
    });
  });
  beforeEach(async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-10-20T12:00:00Z'));
    jest.clearAllMocks();
    for (const call of Object.values(mockApi)) call.mockReset();
    wallet = 'wallet-a';
    await databaseService.mutate([SMS4SATS_TABLE], async tx => {
      tx.execute(`DELETE FROM ${SMS4SATS_TABLE}`);
    });
    mockApi.getCountries.mockResolvedValue([order().country]);
    mockApi.getCatalog.mockResolvedValue([order().service]);
    mockApi.getQuote.mockResolvedValue({ priceSats: 350, availability: 1, country: '151' });
    mockApi.createOrder.mockResolvedValue({
      orderId: 'order-1',
      invoice: 'private-invoice',
      accessToken: 'private-token',
      priceSats: 350,
      status: 'pending_payment',
    });
    mockApi.getOrder.mockImplementation(async () => snapshot());
    context = {
      wallet: {
        getCurrent: () => ({ id: wallet }),
        subscribe: () => () => {},
      },
      payments: {
        decodeLightningInvoice: jest.fn(() => ({
          amount: 350,
          expiresAt: Date.now() / 1000 + 3600,
          payreq: 'private-invoice',
          description: null,
        })),
        getSwapQuote: jest.fn().mockResolvedValue({ totalCost: 400, fees: 50 }),
        payLightningInvoice: jest.fn().mockResolvedValue({ status: 'success' }),
      },
      balances: { getLbtcBalance: jest.fn(() => 1000) },
      database: pluginDatabase,
      secureStorage: secureStorage.forPlugin('sms4sats'),
      format: {} as AquaPluginContext['format'],
      events: { onAppForeground: () => () => {} },
    };
    service = newService();
    service.initialize(context);
    await settle();
    await service.selectService(order().service);
  });
  afterEach(() => {
    service.shutdown();
    jest.useRealTimers();
  });
  async function checkout() {
    await service.createOrder();
    await settle();
  }

  it('never pays during initialization, selection, creation or polling', async () => {
    await checkout();
    await jest.advanceTimersByTimeAsync(15000);
    expect(context.payments.payLightningInvoice).not.toHaveBeenCalled();
    expect(service.getState().flowState).toBe(Sms4SatsFlowState.INVOICE);
  });
  it('does not persist identical snapshots while polling but saves order changes', async () => {
    const pending = snapshot();
    mockApi.getOrder.mockResolvedValue(pending);
    await checkout();
    mockSave.mockClear();
    await jest.advanceTimersByTimeAsync(15000);
    expect(mockSave).not.toHaveBeenCalled();
    mockApi.getOrder.mockResolvedValue({
      ...pending,
      status: 'waiting_for_sms',
      phoneNumber: '+123',
      countryName: 'Argentina',
      countryCallingCode: '+54',
      countryIsoCode: 'AR',
    });
    await jest.advanceTimersByTimeAsync(5000);
    expect(mockSave).toHaveBeenCalledTimes(1);
    expect(service.getState().activeOrder?.snapshot.phoneNumber).toBe('+123');
    expect(service.getState().activeOrder?.snapshot.countryName).toBe('Argentina');
    await jest.advanceTimersByTimeAsync(15000);
    expect(mockSave).toHaveBeenCalledTimes(1);
  });
  it('recovers a failed quote by retrying only that price request without creating an order', async () => {
    const countryCalls = mockApi.getCountries.mock.calls.length;
    const catalogCalls = mockApi.getCatalog.mock.calls.length;
    mockApi.getQuote.mockRejectedValueOnce(new Sms4SatsHttpError(503, 'HTTP_ERROR'));
    await service.selectService({ code: 'lf', name: 'TikTok/Douyin' });
    expect(service.getState()).toMatchObject({
      quotedPriceSats: null,
      priceLoadFailed: true,
      priceError: t('sms4satsQuoteUnavailable'),
      isLoadingPrice: false,
    });
    mockApi.getQuote.mockResolvedValueOnce({ priceSats: 100, availability: 10, country: '6' });
    await service.refreshPrice();
    expect(mockApi.getQuote).toHaveBeenLastCalledWith(order().country.id, 'lf', expect.anything());
    expect(service.getState()).toMatchObject({
      quotedPriceSats: 100,
      priceLoadFailed: false,
      priceError: null,
      isLoadingPrice: false,
    });
    expect(mockApi.getCountries).toHaveBeenCalledTimes(countryCalls);
    expect(mockApi.getCatalog).toHaveBeenCalledTimes(catalogCalls);
    expect(mockApi.createOrder).not.toHaveBeenCalled();
    expect(context.payments.payLightningInvoice).not.toHaveBeenCalled();
  });
  it('clears a pending price request when changing country and ignores its late response', async () => {
    let resolvePrice!: (value: {
      priceSats: number;
      availability: number;
      country: string;
    }) => void;
    mockApi.getQuote.mockReturnValueOnce(
      new Promise(resolve => {
        resolvePrice = resolve;
      }),
    );
    const pending = service.selectService({ code: 'lf', name: 'TikTok/Douyin' });
    const signal = mockApi.getQuote.mock.calls.at(-1)![2] as AbortSignal;
    expect(service.getState().isLoadingPrice).toBe(true);
    await service.selectCountry({ id: '6', name: 'Indonesia' });
    expect(signal.aborted).toBe(true);
    resolvePrice({ priceSats: 100, availability: 10, country: '151' });
    await pending;
    expect(service.getState()).toMatchObject({
      selectedService: null,
      quotedPriceSats: null,
      isLoadingPrice: false,
      priceLoadFailed: false,
      priceError: null,
    });
  });
  it('automatically checks a persistent transient failure again after the cooldown', async () => {
    mockApi.getQuote.mockRejectedValueOnce(new Sms4SatsHttpError(503, 'HTTP_ERROR'));
    await service.selectService({ code: 'lf', name: 'TikTok/Douyin' });
    const calls = mockApi.getQuote.mock.calls.length;
    await service.refreshPriceIfNeeded();
    expect(mockApi.getQuote).toHaveBeenCalledTimes(calls);
    await jest.advanceTimersByTimeAsync(30000);
    await service.refreshPriceIfNeeded();
    expect(mockApi.getQuote).toHaveBeenCalledTimes(calls + 1);
    expect(service.getState().quotedPriceSats).toBe(350);
    expect(mockApi.createOrder).not.toHaveBeenCalled();
    expect(context.payments.payLightningInvoice).not.toHaveBeenCalled();
  });
  it('does not automatically retry unavailable inventory', async () => {
    mockApi.getQuote.mockRejectedValueOnce(new Sms4SatsHttpError(409, 'UNAVAILABLE'));
    await service.selectService({ code: 'lf', name: 'TikTok/Douyin' });
    const calls = mockApi.getQuote.mock.calls.length;
    await jest.advanceTimersByTimeAsync(60000);
    await service.refreshPriceIfNeeded();
    expect(mockApi.getQuote).toHaveBeenCalledTimes(calls);
  });
  it('opens a new checkout after an earlier order has ended', async () => {
    await checkout();
    mockApi.getOrder.mockResolvedValue(snapshot('expired'));
    await jest.advanceTimersByTimeAsync(5000);
    mockApi.createOrder.mockResolvedValueOnce({
      orderId: 'order-2',
      invoice: 'new-invoice',
      accessToken: 'new-token',
      priceSats: 350,
      status: 'pending_payment',
    });
    mockApi.getOrder.mockImplementation(async (id: string) => ({
      ...snapshot(),
      orderId: id,
    }));
    await service.createOrder();
    expect(service.getState().activeOrder?.orderId).toBe('order-2');
    expect(service.getState().flowState).toBe(Sms4SatsFlowState.INVOICE);
    expect(context.payments.payLightningInvoice).not.toHaveBeenCalled();
  });
  it('keeps unfinished orders and only deletes terminal history', async () => {
    await checkout();
    await service.deleteOrder('order-1');
    expect(mockDelete).not.toHaveBeenCalled();
    mockApi.getOrder.mockResolvedValue(snapshot('expired'));
    await jest.advanceTimersByTimeAsync(5000);
    await service.deleteOrder('order-1');
    expect(mockDelete).toHaveBeenCalledTimes(1);
    expect(service.getState().orders).toHaveLength(0);
  });
  it('retries an ambiguous checkout using the persisted original key and selection', async () => {
    mockApi.createOrder.mockRejectedValueOnce(new Error('timeout'));
    await service.createOrder();
    expect(await repository.loadIntent('wallet-a')).not.toBeNull();
    await service.changeSelection();
    await service.createOrder();
    const calls = mockApi.createOrder.mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[0]).toEqual(calls[1]);
    expect(calls[0][1]).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });
  it('recovers an ambiguous checkout after restart even if its catalog entry disappears', async () => {
    mockApi.createOrder.mockRejectedValueOnce(new Error('timeout'));
    await service.createOrder();
    const original = mockApi.createOrder.mock.calls[0];
    service.shutdown();
    mockApi.getCountries.mockResolvedValue([{ id: '151', name: 'United States' }]);
    mockApi.getQuote.mockRejectedValue(new Sms4SatsHttpError(409, 'UNAVAILABLE'));
    service = newService();
    service.initialize(context);
    await settle();
    expect(service.getState().hasPendingCheckout).toBe(true);
    await service.selectCountry({ id: '151', name: 'United States' });
    await service.createOrder();
    expect(mockApi.createOrder.mock.calls[1]).toEqual(original);
    expect(context.payments.payLightningInvoice).not.toHaveBeenCalled();
  });
  it('rejects invalid/expired/mismatched invoices without a payment', async () => {
    await checkout();
    jest.mocked(context.payments.decodeLightningInvoice).mockReturnValue({
      payreq: 'private-invoice',
      amount: 349,
      expiresAt: Date.now() / 1000 + 10,
      description: null,
    });
    await service.payOrder(400, 'order-1');
    expect(context.payments.payLightningInvoice).not.toHaveBeenCalled();
    expect(service.getState().failureMessage).toBe(t('sms4satsInvalidInvoice'));
    jest.mocked(context.payments.decodeLightningInvoice).mockReturnValue({
      payreq: 'private-invoice',
      amount: 350,
      expiresAt: Date.now() / 1000 - 1,
      description: null,
    });
    await service.payOrder(400, 'order-1');
    expect(context.payments.payLightningInvoice).not.toHaveBeenCalled();
  });
  it('allows a new selection after a definitive out-of-stock rejection', async () => {
    mockApi.createOrder.mockRejectedValueOnce(new Sms4SatsHttpError(409, 'UNAVAILABLE'));
    await service.createOrder();
    expect(await repository.loadIntent('wallet-a')).toBeNull();
    await service.changeSelection();
    await service.selectService({ ...order().service, code: 'wa' });
    await service.createOrder();
    expect(mockApi.createOrder.mock.calls[1][0].service).toBe('wa');
  });
  it('does not spend if the dispatch marker cannot be persisted', async () => {
    await checkout();
    jest
      .mocked(Keychain.setGenericPassword)
      .mockRejectedValueOnce(new Error('secure storage unavailable'));
    await service.payOrder(400, 'order-1');
    expect(context.payments.payLightningInvoice).not.toHaveBeenCalled();
  });
  it('does not pay a dispatched order again after restarting the service', async () => {
    await checkout();
    await service.payOrder(400, 'order-1');
    service.shutdown();
    service = newService();
    service.initialize(context);
    await settle();
    await service.payOrder(400, 'order-1');
    expect(context.payments.payLightningInvoice).toHaveBeenCalledTimes(1);
    expect(service.getState().flowState).toBe(Sms4SatsFlowState.WAITING);
  });
  it('rechecks fees and spendable balance at dispatch', async () => {
    await checkout();
    jest.mocked(context.payments.getSwapQuote).mockResolvedValue({ totalCost: 410, fees: 60 });
    await service.payOrder(400, 'order-1');
    expect(context.payments.payLightningInvoice).not.toHaveBeenCalled();
    expect(service.getState().failureMessage).toBe(t('sms4satsPriceChanged'));
    jest.mocked(context.balances.getLbtcBalance).mockReturnValue(399);
    await service.payOrder(410, 'order-1');
    expect(context.payments.payLightningInvoice).not.toHaveBeenCalled();
  });
  it('does not pay if the invoice expires while estimating fees', async () => {
    await checkout();
    jest.mocked(context.payments.decodeLightningInvoice).mockReturnValue({
      payreq: 'private-invoice',
      amount: 350,
      expiresAt: Date.now() / 1000 + 1,
      description: null,
    });
    jest.mocked(context.payments.getSwapQuote).mockImplementation(async () => {
      jest.setSystemTime(Date.now() + 2000);
      return { totalCost: 400, fees: 50 };
    });
    await service.payOrder(400, 'order-1');
    expect(context.payments.payLightningInvoice).not.toHaveBeenCalled();
    expect(service.getState().failureMessage).toBe(t('sms4satsInvalidInvoice'));
  });
  it('persists dispatch before spending and rejects duplicate and ambiguous retries', async () => {
    await checkout();
    jest
      .mocked(context.payments.payLightningInvoice)
      .mockResolvedValue({ status: 'failed', errorMessage: 'private-token' });
    await Promise.all([service.payOrder(400, 'order-1'), service.payOrder(400, 'order-1')]);
    await settle();
    await service.payOrder(400, 'order-1');
    expect(context.payments.payLightningInvoice).toHaveBeenCalledTimes(1);
    const started = mockSave.mock.calls.findIndex(([saved]) => saved.paymentStarted);
    expect(started).toBeGreaterThanOrEqual(0);
    expect(mockSave.mock.invocationCallOrder[started]).toBeLessThan(
      jest.mocked(context.payments.payLightningInvoice).mock.invocationCallOrder[0],
    );
    expect(service.getState().activeOrder?.paymentStarted).toBe(true);
  });
  it('does not cancel based on a local three-minute clock', async () => {
    await checkout();
    mockApi.getOrder.mockResolvedValue({
      ...snapshot('waiting_for_sms'),
      cancellation: { eligible: false, availableAt: new Date(Date.now() - 600000).toISOString() },
    });
    await service.cancelOrder();
    expect(mockApi.cancelOrder).not.toHaveBeenCalled();
  });
  it('does not start a payment while cancellation is in flight', async () => {
    await checkout();
    let finish!: (value: ReturnType<typeof snapshot>) => void;
    mockApi.cancelOrder.mockReturnValue(
      new Promise(resolve => {
        finish = resolve;
      }),
    );
    const cancellation = service.cancelOrder();
    await settle();
    await service.payOrder(400, 'order-1');
    expect(context.payments.payLightningInvoice).not.toHaveBeenCalled();
    finish(snapshot('cancelled'));
    await cancellation;
  });
  it('continues through expiry and settlement transitions while preserving a code', async () => {
    await checkout();
    mockApi.getOrder.mockResolvedValue({
      ...snapshot('code_received'),
      expiresAt: new Date(Date.now() - 1).toISOString(),
      messages: [{ id: 'message', code: '001234' }],
    });
    await jest.advanceTimersByTimeAsync(5000);
    expect(service.getState().flowState).toBe(Sms4SatsFlowState.WAITING);
    expect(service.getState().waitingData.code).toBe('001234');
    mockApi.getOrder.mockResolvedValue({
      ...snapshot('completed'),
      messages: [{ id: 'message', code: '001234' }],
    });
    await jest.advanceTimersByTimeAsync(5000);
    expect(service.getState().flowState).toBe(Sms4SatsFlowState.COMPLETED);
  });
  it('never spends from a new wallet when an old wallet quote finishes', async () => {
    await checkout();
    let finish!: (value: { totalCost: number; fees: number }) => void;
    jest.mocked(context.payments.getSwapQuote).mockReturnValue(
      new Promise(resolve => {
        finish = resolve;
      }),
    );
    const payment = service.payOrder(400, 'order-1');
    await settle();
    wallet = 'wallet-b';
    await service.syncWallet(wallet);
    finish({ totalCost: 400, fees: 50 });
    await payment;
    expect(context.payments.payLightningInvoice).not.toHaveBeenCalled();
    expect(service.getState().activeOrder).toBeNull();
  });
  it.each(['cancelled', 'expired', 'completed'])(
    'recovers a %s replay and unlocks a new selection',
    async status => {
      mockApi.createOrder.mockRejectedValueOnce(new Error('timeout'));
      await service.createOrder();
      const original = mockApi.createOrder.mock.calls[0];
      mockApi.createOrder.mockResolvedValueOnce({
        orderId: 'order-1',
        invoice: 'private-invoice',
        accessToken: 'private-token',
        priceSats: 350,
        status,
      });
      mockApi.getOrder.mockResolvedValue(snapshot(status));
      await service.createOrder();
      expect(mockApi.createOrder.mock.calls[1]).toEqual(original);
      expect(service.getState().activeOrder?.snapshot.status).toBe(status);
      expect(await repository.loadIntent(wallet)).toBeNull();
      await service.changeSelection();
      await service.selectCountry({ id: '39', name: 'Argentina' });
      expect(service.getState().selectedCountry?.id).toBe('39');
      expect(context.payments.payLightningInvoice).not.toHaveBeenCalled();
    },
  );
  it('refreshes an original pending creation response before showing an expired replay', async () => {
    mockApi.getOrder.mockResolvedValue(snapshot('expired'));
    await checkout();
    expect(service.getState().activeOrder?.snapshot.status).toBe('expired');
    expect(service.getState().flowState).toBe(Sms4SatsFlowState.FAILURE);
    expect(await repository.loadIntent(wallet)).toBeNull();
  });
  it('keeps the same checkout key when the authoritative snapshot cannot be fetched', async () => {
    mockApi.getOrder.mockRejectedValueOnce(new Error('offline'));
    await service.createOrder();
    expect(await repository.loadIntent(wallet)).not.toBeNull();
    await service.createOrder();
    expect(mockApi.createOrder.mock.calls[1]).toEqual(mockApi.createOrder.mock.calls[0]);
    expect(await repository.loadIntent(wallet)).toBeNull();
  });
  it('persists creation once before clearing its recovery intent', async () => {
    mockSave.mockClear();
    await checkout();
    expect(mockSave).toHaveBeenCalledTimes(1);
    expect(await repository.load(wallet)).toHaveLength(1);
    expect(await repository.loadIntent(wallet)).toBeNull();
  });
  it('retains the original intent after a failed order save', async () => {
    const original = jest.mocked(Keychain.setGenericPassword).getMockImplementation()!;
    jest.mocked(Keychain.setGenericPassword).mockImplementation(async (name, value, options) => {
      if (options?.service?.includes('order%3A')) throw new Error('write failed');
      return original(name, value, options);
    });
    await service.createOrder();
    expect(await repository.loadIntent(wallet)).not.toBeNull();
    jest.mocked(Keychain.setGenericPassword).mockImplementation(original);
    await service.createOrder();
    expect(mockApi.createOrder.mock.calls[1]).toEqual(mockApi.createOrder.mock.calls[0]);
    expect(await repository.load(wallet)).toHaveLength(1);
  });
  it.each(['pay', 'poll', 'cancel'])(
    'rejects an inconsistent %s snapshot without poisoning stored history',
    async operation => {
      await checkout();
      mockApi.getOrder.mockResolvedValue({ ...snapshot(), priceSats: 999 });
      if (operation === 'pay') await service.payOrder(400, 'order-1');
      if (operation === 'cancel') await service.cancelOrder();
      if (operation === 'poll') await jest.advanceTimersByTimeAsync(5000);
      expect((await repository.load(wallet))[0].snapshot.priceSats).toBe(350);
      expect(context.payments.payLightningInvoice).not.toHaveBeenCalled();
      expect(mockApi.cancelOrder).not.toHaveBeenCalled();
    },
  );
  it('rejects an inconsistent cancellation response before persistence', async () => {
    await checkout();
    mockApi.cancelOrder.mockResolvedValue({ ...snapshot('cancelled'), priceSats: 999 });
    await service.cancelOrder();
    expect((await repository.load(wallet))[0].snapshot.status).toBe('pending_payment');
  });
  it('persists the dispatch marker when polling supersedes the snapshot during fee estimation', async () => {
    mockApi.getOrder.mockResolvedValue({ ...snapshot(), updatedAt: '2026-10-20T12:00:00Z' });
    await checkout();
    let finish!: (value: { totalCost: number; fees: number }) => void;
    jest.mocked(context.payments.getSwapQuote).mockReturnValueOnce(
      new Promise(resolve => {
        finish = resolve;
      }),
    );
    const pending = service.payOrder(400, 'order-1');
    await settle();
    mockApi.getOrder.mockResolvedValue({ ...snapshot(), updatedAt: '2026-10-20T12:00:05Z' });
    await jest.advanceTimersByTimeAsync(5000);
    jest.mocked(context.payments.payLightningInvoice).mockImplementationOnce(async () => {
      expect((await repository.load(wallet))[0].paymentStarted).toBe(true);
      return { status: 'failed' };
    });
    finish({ totalCost: 400, fees: 50 });
    await pending;
    service.shutdown();
    service = newService();
    service.initialize(context);
    await settle();
    await service.payOrder(400, 'order-1');
    expect(context.payments.payLightningInvoice).toHaveBeenCalledTimes(1);
    expect((await repository.load(wallet))[0].snapshot.updatedAt).toBe('2026-10-20T12:00:05Z');
  });
  it('does not dispatch when polling completes cancellation during fee estimation', async () => {
    await checkout();
    let finish!: (value: { totalCost: number; fees: number }) => void;
    jest.mocked(context.payments.getSwapQuote).mockReturnValueOnce(
      new Promise(resolve => {
        finish = resolve;
      }),
    );
    const pending = service.payOrder(400, 'order-1');
    await settle();
    mockApi.getOrder.mockResolvedValue(snapshot('cancelled'));
    await jest.advanceTimersByTimeAsync(5000);
    finish({ totalCost: 400, fees: 50 });
    await pending;
    expect(context.payments.payLightningInvoice).not.toHaveBeenCalled();
    expect((await repository.load(wallet))[0].snapshot.status).toBe('cancelled');
  });
  it('blocks new checkout when a restored index has no secure record', async () => {
    service.shutdown();
    await repository.save(order('completed'));
    await Keychain.resetGenericPassword({
      service: 'com.aquawallet.sms4sats.v2.wallet-a.order%3Aorder-1',
    });
    service = newService();
    service.initialize(context);
    await settle();
    await service.selectService(order().service);
    await checkout();
    expect(service.getState().storageRecoveryRequired).toBe(true);
    expect(service.getState().activeOrder).toBeNull();
    expect(mockApi.createOrder).not.toHaveBeenCalled();
  });
  it.each(['expiring', 'cancelling'])(
    'does not dispatch after a timestamp-less poll enters %s during the quote',
    async status => {
      await checkout();
      let finish!: (value: { totalCost: number; fees: number }) => void;
      jest.mocked(context.payments.getSwapQuote).mockReturnValueOnce(
        new Promise(resolve => {
          finish = resolve;
        }),
      );
      const payment = service.payOrder(400, 'order-1');
      await settle();
      mockApi.getOrder.mockResolvedValue(snapshot(status));
      await jest.advanceTimersByTimeAsync(5000);
      finish({ totalCost: 400, fees: 50 });
      await payment;
      expect(context.payments.payLightningInvoice).not.toHaveBeenCalled();
      expect((await repository.load(wallet))[0].snapshot.status).toBe(status);
    },
  );
  it('blocks cancellation between dispatch and server payment acceptance', async () => {
    await checkout();
    await service.payOrder(400, 'order-1');
    await service.cancelOrder();
    expect(mockApi.cancelOrder).not.toHaveBeenCalled();
    mockApi.getOrder.mockResolvedValue({
      ...snapshot('waiting_for_sms'),
      paidAt: new Date().toISOString(),
    });
    mockApi.cancelOrder.mockResolvedValue(snapshot('cancelled'));
    await jest.advanceTimersByTimeAsync(5000);
    await service.cancelOrder();
    expect(service.getState().activeOrder?.snapshot.status).toBe('cancelled');
  });
  it.each(['cancelling', 'expiring', 'settlement_pending', 'release_pending'])(
    'ignores a delayed unversioned poll after cancellation advances to %s',
    async status => {
      const waiting = snapshot('waiting_for_sms');
      mockApi.getOrder.mockResolvedValue(waiting);
      await checkout();
      let finish!: (value: ReturnType<typeof snapshot>) => void;
      mockApi.getOrder.mockReturnValueOnce(
        new Promise(resolve => {
          finish = resolve;
        }),
      );
      await jest.advanceTimersByTimeAsync(5000);
      const newer = {
        ...waiting,
        status,
        phoneNumber: '+54123456789',
        messages: [{ id: 'message-1', code: '123456', receivedAt: new Date().toISOString() }],
      };
      mockApi.cancelOrder.mockResolvedValue(newer);
      await service.cancelOrder();
      expect(service.getState().activeOrder?.snapshot.status).toBe(status);
      finish(waiting);
      await settle();
      expect((await repository.load(wallet))[0].snapshot).toMatchObject(newer);
      expect(service.getState().activeOrder?.snapshot.status).toBe(status);
      mockApi.getOrder.mockResolvedValue(snapshot('cancelled'));
      await jest.advanceTimersByTimeAsync(5000);
      expect((await repository.load(wallet))[0].snapshot.status).toBe('cancelled');
    },
  );
  it('accepts a delayed response with a demonstrably newer server timestamp', async () => {
    const waiting = { ...snapshot('waiting_for_sms'), updatedAt: '2026-10-20T12:00:00Z' };
    mockApi.getOrder.mockResolvedValue(waiting);
    await checkout();
    let finish!: (value: ReturnType<typeof snapshot>) => void;
    mockApi.getOrder.mockReturnValueOnce(
      new Promise(resolve => {
        finish = resolve;
      }),
    );
    await jest.advanceTimersByTimeAsync(5000);
    mockApi.cancelOrder.mockResolvedValue({
      ...waiting,
      status: 'cancelling',
      updatedAt: '2026-10-20T12:00:05Z',
    });
    await service.cancelOrder();
    finish({ ...waiting, status: 'cancelled', updatedAt: '2026-10-20T12:00:06Z' });
    await settle();
    expect((await repository.load(wallet))[0].snapshot.status).toBe('cancelled');
  });
  it('passes the approved total to execution and allows reconfirmation after a price increase', async () => {
    await checkout();
    jest.mocked(context.payments.payLightningInvoice).mockResolvedValueOnce({
      status: 'failed',
      dispatched: false,
      failureReason: 'priceChanged',
    });
    await service.payOrder(400, 'order-1');
    expect(context.payments.payLightningInvoice).toHaveBeenCalledWith(
      'private-invoice',
      350,
      400,
      undefined,
    );
    expect((await repository.load(wallet))[0].paymentStarted).toBe(false);
    expect(service.getState().paymentError).toBe(t('sms4satsPriceChanged'));
    await service.payOrder(410, 'order-1');
    expect(context.payments.payLightningInvoice).toHaveBeenLastCalledWith(
      'private-invoice',
      350,
      410,
      undefined,
    );
    expect((await repository.load(wallet))[0].paymentStarted).toBe(true);
  });
  it('persists the unfunded swap reference and reuses it after restart and polling', async () => {
    await checkout();
    jest.mocked(context.payments.payLightningInvoice).mockResolvedValueOnce({
      status: 'failed',
      dispatched: false,
      failureReason: 'priceChanged',
      retrySwapId: 'prepared-swap',
    });
    await service.payOrder(400, 'order-1');
    expect((await repository.load(wallet))[0].paymentRetrySwapId).toBe('prepared-swap');
    service.shutdown();
    service = newService();
    service.initialize(context);
    await settle();
    await service.openOrder('order-1');
    await jest.advanceTimersByTimeAsync(5000);
    await service.payOrder(410, 'order-1');
    expect(context.payments.getSwapQuote).toHaveBeenLastCalledWith(
      'private-invoice',
      'prepared-swap',
    );
    expect(context.payments.payLightningInvoice).toHaveBeenLastCalledWith(
      'private-invoice',
      350,
      410,
      'prepared-swap',
    );
  });

  it('persists the new-invoice recovery choice, blocks repeat payment, and cancels before restarting checkout', async () => {
    await checkout();
    jest.mocked(context.payments.payLightningInvoice).mockResolvedValueOnce({
      status: 'failed',
      dispatched: false,
      failureReason: 'newInvoiceRequired',
    });
    await service.payOrder(400, 'order-1');
    expect((await repository.load(wallet))[0]).toMatchObject({
      paymentStarted: false,
      paymentNeedsNewInvoice: true,
    });
    expect(service.getState().paymentError).toBe(t('sms4satsNewInvoiceRequired'));
    service.shutdown();
    service = newService();
    service.initialize(context);
    await settle();
    await service.openOrder('order-1');
    await service.payOrder(400, 'order-1');
    expect(context.payments.payLightningInvoice).toHaveBeenCalledTimes(1);
    mockApi.cancelOrder.mockRejectedValueOnce(new Error('offline'));
    await service.changeSelection();
    expect(service.getState().activeOrder?.orderId).toBe('order-1');
    expect(mockApi.createOrder).toHaveBeenCalledTimes(1);
    mockApi.cancelOrder.mockResolvedValue(snapshot('cancelled'));
    await service.changeSelection();
    expect(service.getState().flowState).toBe(Sms4SatsFlowState.SELECTION);
    expect(service.getState().activeOrder).toBeNull();
    expect(context.payments.payLightningInvoice).toHaveBeenCalledTimes(1);
  });

  it('allows retry only when the payment adapter proves no dispatch occurred', async () => {
    await checkout();
    jest
      .mocked(context.payments.payLightningInvoice)
      .mockResolvedValueOnce({ status: 'failed', dispatched: false });
    await service.payOrder(400, 'order-1');
    expect((await repository.load(wallet))[0].paymentStarted).toBe(false);
    expect(service.getState().flowState).toBe(Sms4SatsFlowState.INVOICE);
    expect(service.getState().paymentError).toBe(t('sms4satsPaymentRefused'));
    await service.payOrder(400, 'order-1');
    expect(context.payments.payLightningInvoice).toHaveBeenCalledTimes(2);
  });
  it('shows the newest code and leaves checkout selection intact when viewing history', async () => {
    await checkout();
    mockApi.getOrder.mockResolvedValue({
      ...snapshot('code_received'),
      messages: [{ id: 'one', code: '111111', receivedAt: '2026-10-20T12:00:00Z' }],
    });
    await jest.advanceTimersByTimeAsync(5000);
    mockApi.getOrder.mockResolvedValue({
      ...snapshot('code_received'),
      messages: [
        { id: 'two', code: '222222', receivedAt: '2026-10-20T12:01:00Z' },
        { id: 'one', code: '111111', receivedAt: '2026-10-20T12:00:00Z' },
      ],
    });
    await jest.advanceTimersByTimeAsync(5000);
    expect(service.getState().waitingData.code).toBe('222222');
    service.closeOrder();
    await service.selectCountry({ id: 'other', name: 'Other' });
    await service.selectService({ code: 'go', name: 'Google' });
    await service.openOrder('order-1');
    expect(service.getState().selectedService?.code).toBe('go');
    expect(service.getState().selectedCountry?.id).toBe('other');
  });
  it('can archive an inaccessible order without claiming a refund or losing recovery details', async () => {
    await checkout();
    await service.payOrder(400, 'order-1');
    mockApi.getOrder.mockRejectedValue(new Sms4SatsHttpError(404, 'NOT_FOUND'));
    await jest.advanceTimersByTimeAsync(5000);
    expect(service.getState().activeOrder?.recoveryRequired).toBe(true);
    await service.archiveOrder();
    const saved = (await repository.load(wallet))[0];
    expect(saved.archived).toBe(true);
    expect(saved.paymentStarted).toBe(true);
    expect(saved.snapshot.status).toBe('pending_payment');
    expect(saved.accessToken).toBe('private-token');
    expect(service.getState().activeOrder).toBeNull();
    await service.openOrder(saved.orderId);
    await service.payOrder(400, saved.orderId);
    expect(context.payments.payLightningInvoice).toHaveBeenCalledTimes(1);
  });
  it('removes an archived order only when explicitly deleted, without cancelling or paying', async () => {
    await repository.save({ ...order('waiting_for_sms'), archived: true });
    await service.retryStorage();
    await service.deleteOrder('order-1');
    expect(service.getState().orders).toEqual([]);
    expect(await repository.load(wallet)).toEqual([]);
    expect(await Keychain.getAllGenericPasswordServices()).toEqual([]);
    expect(mockApi.cancelOrder).not.toHaveBeenCalled();
    expect(context.payments.payLightningInvoice).not.toHaveBeenCalled();
  });
  it('does not recreate a deleted archived order when an earlier poll completes', async () => {
    await checkout();
    mockApi.getOrder.mockRejectedValueOnce(new Sms4SatsHttpError(404, 'NOT_FOUND'));
    await jest.advanceTimersByTimeAsync(5000);
    let finish!: (value: ReturnType<typeof snapshot>) => void;
    mockApi.getOrder.mockReturnValueOnce(
      new Promise(resolve => {
        finish = resolve;
      }),
    );
    await jest.advanceTimersByTimeAsync(10000);
    await service.archiveOrder();
    await service.deleteOrder('order-1');
    finish(snapshot('waiting_for_sms'));
    await settle();
    expect(service.getState().orders).toEqual([]);
    expect(await repository.load(wallet)).toEqual([]);
  });
  it('forgets only confirmed unreadable index rows and leaves secure records and other wallets intact', async () => {
    await repository.save(order('completed'));
    await pluginDatabase.upsert(SMS4SATS_TABLE, { order_id: 'missing', wallet_id: wallet }, [
      'order_id',
    ]);
    await pluginDatabase.upsert(SMS4SATS_TABLE, { order_id: 'bad', wallet_id: wallet }, [
      'order_id',
    ]);
    await pluginDatabase.upsert(SMS4SATS_TABLE, { order_id: 'other', wallet_id: 'wallet-b' }, [
      'order_id',
    ]);
    await Keychain.setGenericPassword('sms4sats', '{bad', {
      service: 'com.aquawallet.sms4sats.v2.wallet-a.order%3Abad',
    });
    await service.retryStorage();
    expect(service.getState().unreadableOrderIds.sort()).toEqual(['bad', 'missing']);
    expect(service.getState().storageRecoveryRequired).toBe(true);
    await service.forgetUnreadableOrders(wallet, ['missing']);
    expect(service.getState().storageRecoveryRequired).toBe(true);
    await service.forgetUnreadableOrders(wallet, ['bad']);
    expect(service.getState().storageRecoveryRequired).toBe(false);
    expect(service.getState().orders.map(o => o.orderId)).toEqual(['order-1']);
    expect(
      await Keychain.getGenericPassword({
        service: 'com.aquawallet.sms4sats.v2.wallet-a.order%3Abad',
      }),
    ).toMatchObject({ password: '{bad' });
    expect(
      await pluginDatabase.select(SMS4SATS_TABLE, { where: { wallet_id: 'wallet-b' } }),
    ).toHaveLength(1);
    await service.selectService(order().service);
    await service.createOrder();
    expect(mockApi.createOrder).toHaveBeenCalledTimes(1);
  });
  it('recovers a readable record instead of forgetting it after a temporary read failure', async () => {
    await repository.save(order('completed'));
    jest
      .mocked(Keychain.getGenericPassword)
      .mockResolvedValueOnce(false)
      .mockRejectedValueOnce(new Error('locked'));
    await service.retryStorage();
    expect(service.getState().unreadableOrderIds).toEqual(['order-1']);
    await service.forgetUnreadableOrders(wallet, ['order-1']);
    expect(service.getState().storageRecoveryRequired).toBe(false);
    expect(service.getState().orders).toHaveLength(1);
    expect(await repository.load(wallet)).toHaveLength(1);
  });
  it('ignores a forget confirmation from the previous wallet', async () => {
    await pluginDatabase.upsert(SMS4SATS_TABLE, { order_id: 'missing', wallet_id: wallet }, [
      'order_id',
    ]);
    await service.retryStorage();
    wallet = 'wallet-b';
    await service.syncWallet(wallet);
    await service.forgetUnreadableOrders('wallet-a', ['missing']);
    expect(
      await pluginDatabase.select(SMS4SATS_TABLE, { where: { wallet_id: 'wallet-a' } }),
    ).toHaveLength(1);
    expect(service.getState().storageRecoveryRequired).toBe(false);
  });
  it('restores and polls readable orders despite a malformed checkout intent and a hung catalog', async () => {
    service.shutdown();
    await repository.save(order('waiting_for_sms'));
    await Keychain.setGenericPassword('sms4sats', '{bad', {
      service: 'com.aquawallet.sms4sats.v2.wallet-a.checkout',
    });
    mockApi.getCountries.mockReturnValue(new Promise(() => {}));
    mockApi.getOrder.mockResolvedValue({
      ...snapshot('code_received'),
      messages: [{ id: 'one', code: '123456' }],
    });
    service = newService();
    service.initialize(context);
    await settle();
    expect(service.getState().waitingData.code).toBe('123456');
    expect(service.getState().storageRecoveryRequired).toBe(true);
    await service.discardCheckout();
    expect(await repository.loadIntent(wallet)).toBeNull();
    expect(service.getState().storageRecoveryRequired).toBe(false);
  });
  it('reopens restored unfinished orders without needing a new Buy selection', async () => {
    await checkout();
    service.shutdown();
    service = newService();
    service.initialize(context);
    await settle();
    expect(service.getState().selectedService).toBeNull();
    service.closeOrder();
    mockApi.createOrder.mockClear();
    await service.createOrder();
    expect(service.getState().activeOrder?.orderId).toBe('order-1');
    expect(mockApi.createOrder).not.toHaveBeenCalled();
  });
  it('waits for an in-flight creation before removing a deleted wallet’s secure records', async () => {
    let finish!: (value: unknown) => void;
    mockApi.createOrder.mockReturnValue(
      new Promise(resolve => {
        finish = resolve;
      }),
    );
    const creating = service.createOrder();
    await settle();
    const deleting = service
      .prepareWalletDeletion(wallet)
      .then(() => secureStorage.deletePluginWalletData(wallet));
    finish({
      orderId: 'order-1',
      accessToken: 'private-token',
      invoice: 'private-invoice',
      priceSats: 350,
      status: 'pending_payment',
    });
    await creating;
    await deleting;
    expect(await repository.loadIntent(wallet)).toBeNull();
    expect(await Keychain.getAllGenericPasswordServices()).toEqual([]);
    expect(service.getState().orders).toEqual([]);
  });
});
