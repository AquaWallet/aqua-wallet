import { secureStorage } from '../../src/services/storage/SecureStorageService';
import React from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { NavigationContext, NavigationRouteContext } from '@react-navigation/native';
import { AquaToastProvider } from '../../src/components/Toast/AquaToastProvider';
import { Sms4SatsInternalService } from '../../src/plugins/sms4sats/Sms4SatsInternalService';
import { Sms4SatsStorage } from '../../src/plugins/sms4sats/storage';
import { SMS4SATS_TABLE, SMS4SATS_CREATE_STATEMENTS } from '../../src/plugins/sms4sats/schema';
import type { Sms4SatsActiveOrder } from '../../src/plugins/sms4sats/types';
import type { AquaPluginContext } from '../../src/plugins/PluginContext';
import { databaseService } from '../../src/services/database';
import { pluginDatabase } from './fakes/pluginDatabase';
import { smsTestUtils } from './smsFormatting';
import { Asset, AssetId } from '../../src/services/wallet/types';

export async function settleSms() {
  for (let i = 0; i < 100; i++) await Promise.resolve();
}

export async function createSmsHarness(
  template: Sms4SatsActiveOrder,
  saved: Sms4SatsActiveOrder[] = [],
) {
  await databaseService.initialize();
  await databaseService.mutate([SMS4SATS_TABLE], async tx => {
    SMS4SATS_CREATE_STATEMENTS.forEach(statement => tx.execute(statement));
    tx.execute(`DELETE FROM ${SMS4SATS_TABLE}`);
  });
  const storage = new Sms4SatsStorage(pluginDatabase, secureStorage.forPlugin('sms4sats'));
  for (const item of saved) await storage.save(item);
  const api = {
    getCountries: jest.fn(async () => [template.country]),
    getCatalog: jest.fn(async () => [template.service]),
    getQuote: jest.fn(async () => ({
      priceSats: template.priceSats,
      availability: 1,
      country: template.country.id,
    })),
    createOrder: jest.fn(async () => ({ ...template, status: 'pending_payment' })),
    getOrder: jest.fn(async () => template.snapshot),
    cancelOrder: jest.fn(async () => ({ ...template.snapshot, status: 'cancelled' })),
  };
  let balance = 1000;
  const foreground = new Set<() => void>();
  const utils = smsTestUtils();
  const context: AquaPluginContext = {
    wallet: { getCurrent: () => ({ id: template.walletId }), subscribe: () => () => {} },
    database: pluginDatabase,
    secureStorage: secureStorage.forPlugin('sms4sats'),
    payments: {
      decodeLightningInvoice: () => ({
        payreq: template.invoice,
        amount: template.priceSats,
        expiresAt: Date.now() / 1000 + 3600,
        description: null,
      }),
      getSwapQuote: jest.fn(async () => ({ totalCost: template.priceSats + 50, fees: 50 })),
      payLightningInvoice: jest.fn(async () => ({ status: 'success' as const })),
    },
    balances: { getLbtcBalance: () => balance },
    events: {
      onAppForeground: handler => {
        foreground.add(handler);
        return () => {
          foreground.delete(handler);
        };
      },
    },
    format: {
      cryptoSats: amount => utils.format.crypto(amount, Asset.fromId(AssetId.LBTC)),
      fiat: utils.format.fiat,
      satoshisToFiat: () => null,
    },
  };
  const service = new Sms4SatsInternalService(api);
  service.initialize(context);
  await settleSms();
  let focused = true;
  const listeners = new Map<string, Set<() => void>>();
  const navigation = {
    isFocused: () => focused,
    addListener: (event: string, callback: () => void) => {
      const group = listeners.get(event) ?? new Set();
      group.add(callback);
      listeners.set(event, group);
      return () => group.delete(callback);
    },
    setOptions: jest.fn(),
    goBack: jest.fn(),
    canGoBack: () => true,
    navigate: jest.fn(),
    getParent: () => undefined,
  };
  const focus = (next: boolean) => {
    focused = next;
    listeners.get(next ? 'focus' : 'blur')?.forEach(callback => callback());
  };
  function Wrapper({ children }: React.PropsWithChildren) {
    return (
      <NavigationContext.Provider value={navigation as never}>
        <NavigationRouteContext.Provider value={{ key: 'sms', name: '/plugin/sms4satsScreen' }}>
          <GestureHandlerRootView>
            <AquaToastProvider>{children}</AquaToastProvider>
          </GestureHandlerRootView>
        </NavigationRouteContext.Provider>
      </NavigationContext.Provider>
    );
  }
  return {
    api,
    context,
    service,
    storage,
    navigation,
    focus,
    Wrapper,
    setBalance: (value: number) => {
      balance = value;
    },
    foreground: () => foreground.forEach(handler => handler()),
  };
}
