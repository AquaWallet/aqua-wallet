import { logger } from '../../utils/logger';
import { ObservableManager } from '../../utils/observable';
import type { IObservable, Observer } from '../../utils/observable';
import type { AquaPluginContext, PluginWalletInfo } from '../PluginContext';

const LOG_TAG = 'DevToolsPlugin';

class DevToolsInternalService implements IObservable<PluginWalletInfo | null> {
  private readonly observable = new ObservableManager<PluginWalletInfo | null>(LOG_TAG);

  private context: AquaPluginContext | null = null;
  private walletUnsubscribe: (() => void) | null = null;
  private currentWallet: PluginWalletInfo | null = null;

  subscribe(observer: Observer<PluginWalletInfo | null>): () => void {
    return this.observable.subscribe(observer);
  }

  initialize(context: AquaPluginContext): void {
    this.walletUnsubscribe?.();
    this.context = context;
    this.currentWallet = context.wallet.getCurrent();

    this.walletUnsubscribe = context.wallet.subscribe(wallet => {
      this.currentWallet = wallet;
      this.observable.notify(wallet);
    });

    logger.log(LOG_TAG, 'DevTools plugin initialized');
  }

  getContext(): AquaPluginContext {
    if (!this.context) throw new Error('[DevToolsPlugin] Not initialized.');
    return this.context;
  }

  getCurrentWallet(): PluginWalletInfo | null {
    return this.currentWallet;
  }
}

export const devToolsInternalService = new DevToolsInternalService();
