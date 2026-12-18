import { NativeModules } from 'react-native';
import { logger } from '../../utils/logger';

const LOG_TAG = 'NativeWidgetBridge';

export interface INativeWidgetBridge {
  /** Returns true if the config changed or a previous reload is pending. */
  writeConfig(kind: string, json: string): Promise<boolean>;
  reloadAllTimelines(): Promise<void>;
}

let missingModuleReported = false;

export function getNativeWidgetBridge(): INativeWidgetBridge | null {
  const module = NativeModules.AquaWidgetBridge as INativeWidgetBridge | undefined;
  if (!module) {
    if (!missingModuleReported) {
      missingModuleReported = true;
      logger.error(LOG_TAG, 'AquaWidgetBridge not linked; widgets keep their last config');
    }
    return null;
  }
  return module;
}
