import React from 'react';
import type { AquaPlugin } from '../PluginContext';
import type { PluginRouteParams } from '../../navigation/types';
import { AquaIcon } from '../../components/Icon/AquaIcon';
import { DevToolsScreen } from './screens/DevToolsScreen';
import { devToolsInternalService } from './DevToolsInternalService';

export const DEVTOOLS_ROUTE = '/plugin/devtoolsScreen' as const satisfies keyof PluginRouteParams;

export const DevToolsPlugin: AquaPlugin = {
  id: 'devtools',
  name: 'Dev Tools',
  version: '1.0.0',

  tile: {
    title: 'Dev Tools',
    subtitleKey: 'devtoolsTileSubtitle',
    // color is always provided by the tile renderer; non-null assertion is safe here
    icon: ({ size, color }) => React.createElement(AquaIcon.tool, { size, color: color! }),
  },

  screen: {
    routeKey: DEVTOOLS_ROUTE,
    component: DevToolsScreen,
  },

  onInitialize(context) {
    devToolsInternalService.initialize(context);
  },
};
