import { NativeModules } from 'react-native';
import { CurrencyCode } from '../../../src/services/utils/types';
import type { Observer } from '../../../src/utils/observable';

type MockSettings = { referenceCurrency: CurrencyCode };

const mockSettingsObservers = new Set<Observer<MockSettings>>();
let mockCurrentSettings: MockSettings = { referenceCurrency: CurrencyCode.USD };

jest.mock('../../../src/services/settings', () => ({
  walletSettingsService: {
    getCurrentSettings: () => mockCurrentSettings,
    subscribe: (observer: Observer<MockSettings>) => {
      mockSettingsObservers.add(observer);
      observer(mockCurrentSettings);
      return () => mockSettingsObservers.delete(observer);
    },
  },
}));

const writeConfig = jest.fn<Promise<boolean>, [string, string]>();
const reloadAllTimelines = jest.fn<Promise<void>, []>();

function emitSettings(referenceCurrency: CurrencyCode): void {
  mockCurrentSettings = { referenceCurrency };
  mockSettingsObservers.forEach(observer => observer(mockCurrentSettings));
}

function writtenConfigs(): Array<Record<string, unknown>> {
  return writeConfig.mock.calls.map(([, json]) => JSON.parse(json));
}

const UPDATED = '1D · Updated {time}';

const flush = (): Promise<void> => new Promise(resolve => setImmediate(resolve));

/** Fresh singletons per test; i18n and the Ankara config must come from the same module registry. */
async function startService() {
  const i18n = jest.requireActual<typeof import('../../../src/i18n')>('../../../src/i18n').default;
  const ankara = jest.requireActual<typeof import('../../../src/config/ankaraConfig')>(
    '../../../src/config/ankaraConfig',
  );
  const { priceWidgetSyncService } = jest.requireActual<
    typeof import('../../../src/services/widget/PriceWidgetSyncService')
  >('../../../src/services/widget/PriceWidgetSyncService');
  priceWidgetSyncService.start();
  return { i18n, ankara };
}

beforeEach(() => {
  jest.resetModules();
  mockSettingsObservers.clear();
  mockCurrentSettings = { referenceCurrency: CurrencyCode.USD };
  writeConfig.mockReset().mockResolvedValue(true);
  reloadAllTimelines.mockReset().mockResolvedValue(undefined);
  NativeModules.AquaWidgetBridge = { writeConfig, reloadAllTimelines };
});

it("shares the wallet currency's format rules, the Ankara URL and the localized title", async () => {
  await startService();

  expect(writtenConfigs()).toStrictEqual([
    {
      ankaraBaseUrl: 'https://ankara.aquabtc.com',
      currency: 'USD',
      format: {
        symbol: '$',
        isSymbolLeading: true,
        thousandsSeparator: ',',
        decimalSeparator: '.',
        decimalPlaces: 2,
      },
      strings: { title: 'Bitcoin Price', updated: UPDATED },
    },
  ]);
  expect(writeConfig.mock.calls[0][0]).toBe('AquaPriceWidget');
  await flush();
  expect(reloadAllTimelines).toHaveBeenCalledTimes(1);
});

it('skips the reload when the widgets already have this config', async () => {
  writeConfig.mockResolvedValue(false);
  await startService();
  await flush();

  expect(writeConfig).toHaveBeenCalledTimes(1);
  expect(reloadAllTimelines).not.toHaveBeenCalled();
});

it('retries a failed reload at the next sync, as the native side still reports it due', async () => {
  reloadAllTimelines.mockRejectedValueOnce(new Error('E_WIDGET_RELOAD'));
  await startService();
  await flush();
  // Unchanged config, but the native pending flag survived the failure.
  writeConfig.mockResolvedValueOnce(true);

  emitSettings(CurrencyCode.USD);
  await flush();

  expect(writeConfig).toHaveBeenCalledTimes(2);
  expect(writtenConfigs()[1]).toStrictEqual(writtenConfigs()[0]);
  expect(reloadAllTimelines).toHaveBeenCalledTimes(2);
});

it('leaves the decision to reload to the native side after a failure', async () => {
  reloadAllTimelines.mockRejectedValueOnce(new Error('E_WIDGET_RELOAD'));
  await startService();
  await flush();
  writeConfig.mockResolvedValue(false);

  emitSettings(CurrencyCode.USD);
  await flush();

  expect(writeConfig).toHaveBeenCalledTimes(2);
  expect(reloadAllTimelines).toHaveBeenCalledTimes(1);
});

it('writes again only when what the widget reads changes', async () => {
  const { i18n } = await startService();

  emitSettings(CurrencyCode.USD);
  emitSettings(CurrencyCode.EUR);
  await i18n.changeLanguage('es');

  expect(writtenConfigs().map(config => [config.currency, config.strings])).toStrictEqual([
    ['USD', { title: 'Bitcoin Price', updated: UPDATED }],
    ['EUR', { title: 'Bitcoin Price', updated: UPDATED }],
    ['EUR', { title: 'Precio del Bitcoin', updated: '1D · Actualizado {time}' }],
  ]);
});

it('follows a switch of the Ankara environment', async () => {
  const { ankara } = await startService();

  ankara.setAnkaraEnvironment(ankara.AnkaraEnvironment.STAGING);

  expect(writtenConfigs().map(config => config.ankaraBaseUrl)).toStrictEqual([
    'https://ankara.aquabtc.com',
    'https://test.aquabtc.com',
  ]);
});

it('shares the config on Android too', async () => {
  const { Platform } = jest.requireActual<typeof import('react-native')>('react-native');
  const platformOS = jest.replaceProperty(Platform, 'OS', 'android');
  try {
    await startService();

    expect(writeConfig.mock.calls.map(([kind]) => kind)).toStrictEqual(['AquaPriceWidget']);
    await flush();
    expect(reloadAllTimelines).toHaveBeenCalledTimes(1);
  } finally {
    platformOS.restore();
  }
});
