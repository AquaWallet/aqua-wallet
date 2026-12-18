// Add one import + register() call per plugin. Nothing else goes here.

import { pluginRegistry } from './PluginRegistry';
import { Sms4SatsPlugin } from './sms4sats';

if (__DEV__) {
  // DevTools is the reference plugin, for debug builds only. require() rather than import:
  // Metro evaluates __DEV__ at bundle time and drops this whole block, module included, from
  // production bundles.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { DevToolsPlugin } = require('./devtools') as typeof import('./devtools');
  pluginRegistry.register(DevToolsPlugin);
}

pluginRegistry.register(Sms4SatsPlugin);
