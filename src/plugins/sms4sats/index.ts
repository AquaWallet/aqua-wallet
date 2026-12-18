import type { AquaPlugin } from '../PluginContext';
import type { PluginRouteParams } from '../../navigation/types';
import { SMS4SatsScreen } from './screens/SMS4SatsScreen';
import { sms4satsInternalService } from './Sms4SatsInternalService';
import { SMS4SATS_TABLE, SMS4SATS_CREATE_STATEMENTS } from './schema';

export const SMS4SATS_ROUTE = '/plugin/sms4satsScreen' as const satisfies keyof PluginRouteParams;

export const Sms4SatsPlugin: AquaPlugin = {
  id: 'sms4sats',
  name: 'sms4sats',
  version: '1.0.0',

  screen: {
    routeKey: SMS4SATS_ROUTE,
    component: SMS4SatsScreen,
  },

  database: {
    tables: [{ name: SMS4SATS_TABLE, createStatements: SMS4SATS_CREATE_STATEMENTS }],
  },

  onWalletDelete(walletId) {
    return sms4satsInternalService.prepareWalletDeletion(walletId);
  },

  onInitialize(context) {
    sms4satsInternalService.initialize(context);
  },
};
