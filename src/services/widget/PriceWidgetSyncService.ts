import i18n, { t } from '../../i18n';
import { getAnkaraBaseUrl } from '../../config/urls';
import { subscribeAnkaraEnvironment } from '../../config/ankaraConfig';
import { walletSettingsService } from '../settings';
import { getCurrencyFormat } from '../utils/helpers';
import type { CurrencyCode, FormatRules } from '../utils/types';
import { logger } from '../../utils/logger';
import { getNativeWidgetBridge, type INativeWidgetBridge } from './NativeWidgetBridge';

const LOG_TAG = 'PriceWidgetSync';

/** Must match `AquaPriceWidget.kind` (iOS) and `PRICE_WIDGET_KIND` (Android). */
const PRICE_WIDGET_KIND = 'AquaPriceWidget';

/** The widget puts the last update's time here, in the device's 12/24-hour format. Must match `UPDATED_TIME` (Android). */
const UPDATED_TIME = '{time}';

/** Keep in step with `PriceWidgetConfig` on iOS and Android. */
export interface PriceWidgetConfig {
  ankaraBaseUrl: string;
  currency: CurrencyCode;
  format: FormatRules;
  strings: { title: string; updated: string };
}

export function buildPriceWidgetConfig(): PriceWidgetConfig {
  const currency = walletSettingsService.getCurrentSettings().referenceCurrency;
  return {
    ankaraBaseUrl: getAnkaraBaseUrl(),
    currency,
    format: getCurrencyFormat(currency),
    strings: { title: t('bitcoinPrice'), updated: t('priceWidgetUpdated', { time: UPDATED_TIME }) },
  };
}

class PriceWidgetSyncService {
  private started = false;
  private lastWritten: string | null = null;
  private failureReported = false;

  start(): void {
    if (this.started) return;
    const bridge = getNativeWidgetBridge();
    if (!bridge) return;
    this.started = true;

    const sync = (): void => {
      void this.sync(bridge);
    };
    walletSettingsService.subscribe(sync);
    subscribeAnkaraEnvironment(sync);
    i18n.on('languageChanged', sync);
  }

  private async sync(bridge: INativeWidgetBridge): Promise<void> {
    const json = JSON.stringify(buildPriceWidgetConfig());
    if (json === this.lastWritten) return;
    this.lastWritten = json;

    try {
      if (await bridge.writeConfig(PRICE_WIDGET_KIND, json)) await bridge.reloadAllTimelines();
    } catch (error) {
      if (this.lastWritten === json) this.lastWritten = null;
      if (!this.failureReported) {
        this.failureReported = true;
        logger.warn(LOG_TAG, 'Could not share settings with the price widget', error);
      }
    }
  }
}

export const priceWidgetSyncService = new PriceWidgetSyncService();
