import { AppState, type AppStateStatus, type NativeEventSubscription } from 'react-native';
import { walletSettingsService } from '../settings/WalletSettingsService';
import { WalletSettingKeys } from '../settings/keys';
import { ObservableManager } from '../../utils/observable';
import { logger } from '../../utils/logger';
import {
  applyBackupReminderSkip,
  isBackupReminderDue,
  isNewLoadAfterBackground,
} from './backupReminder';

const LOG_TAG = 'BackupReminderService';

export interface BackupReminderLoadState {
  isLoadPending: boolean;
  /** Home's other startup notices wait for the next load once the reminder took this one. */
  isReminderShownThisLoad: boolean;
}

export class BackupReminderService {
  private loadPending = true;
  private reminderShownThisLoad = false;
  private backgroundedAt: number | null = null;
  private lastLinkAt: number | null = null;
  private launchLinkCheck: Promise<void> = Promise.resolve();
  private appStateSub: NativeEventSubscription | null = null;
  private readonly skipsInFlight = new Map<string, Promise<void>>();
  private readonly observable = new ObservableManager<BackupReminderLoadState>(LOG_TAG, () =>
    this.getLoadState(),
  );

  // Process-lifetime: after an Android Back-exit, 'active' fires before a remount resubscribes.
  init(): void {
    if (this.appStateSub) return;
    this.appStateSub = AppState.addEventListener('change', this.onAppStateChange);
  }

  getLoadState(): BackupReminderLoadState {
    return {
      isLoadPending: this.loadPending,
      isReminderShownThisLoad: this.reminderShownThisLoad,
    };
  }

  subscribe(observer: (state: BackupReminderLoadState) => void): () => void {
    return this.observable.subscribe(observer);
  }

  /** Holds the launch decision until the link the app was opened with (if any) is known. */
  setLaunchLinkCheck(check: Promise<unknown>): void {
    this.launchLinkCheck = check.then(
      () => undefined,
      () => undefined,
    );
  }

  onPaymentLinkOpened(): void {
    this.lastLinkAt = Date.now();
    this.endLoad('opened by a payment link');
  }

  /** Ends the pending load without a reminder; it is due again on the next load. */
  endLoad = (reason: string): void => {
    if (!this.loadPending) return;
    logger.log(LOG_TAG, `Load ${reason}, reminder skipped until the next load`);
    this.setLoadState(false, false);
  };

  /** `canShow` is asked after the read; while it says no, the load stays pending. */
  takeLoadDecision = async (
    walletId: string,
    canShow: () => boolean = () => true,
  ): Promise<boolean> => {
    await this.launchLinkCheck;
    if (!this.loadPending) return false;
    // The settings cache serves the pre-skip state until the write lands; a failed skip reads as no skip.
    await this.skipsInFlight.get(walletId)?.catch(() => undefined);

    try {
      const settings = await walletSettingsService.getSettings(walletId);
      if (!this.loadPending || !canShow()) return false;

      const isDue = isBackupReminderDue(
        {
          hasReceivedFunds: settings.hasReceivedFunds,
          isBackedUp: settings.isBackedUp,
          snoozedUntil: settings.backupReminderSnoozedUntil,
          firstSkipAt: settings.backupReminderFirstSkipAt,
        },
        Date.now(),
      );
      this.setLoadState(false, isDue);
      logger.log(LOG_TAG, `Load taken, reminder due: ${isDue}`);
      return isDue;
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to read reminder state', error);
      this.setLoadState(false, false);
      return false;
    }
  };

  recordSkip = (walletId: string): Promise<void> => {
    const inFlight = this.skipsInFlight.get(walletId);
    if (inFlight) return inFlight;

    const write = this.writeSkip(walletId).finally(() => this.skipsInFlight.delete(walletId));
    this.skipsInFlight.set(walletId, write);
    return write;
  };

  // Don't overwrite snooze state if reading settings fails.
  private async writeSkip(walletId: string): Promise<void> {
    const settings = await walletSettingsService.getSettingsOrThrow(walletId);
    const skip = applyBackupReminderSkip(
      { firstSkipAt: settings.backupReminderFirstSkipAt },
      Date.now(),
    );
    await walletSettingsService.setValues(walletId, [
      { key: WalletSettingKeys.backupReminderSnoozedUntil, value: String(skip.snoozedUntil) },
      {
        key: WalletSettingKeys.backupReminderFirstSkipAt,
        value: skip.firstSkipAt === null ? '' : String(skip.firstSkipAt),
      },
    ]);
    logger.log(
      LOG_TAG,
      `Skip recorded, snoozed until ${new Date(skip.snoozedUntil).toISOString()}` +
        (skip.firstSkipAt === null ? ' (second skip, count reset)' : ''),
    );
  }

  private onAppStateChange = (nextState: AppStateStatus): void => {
    // 'inactive' alone (a system sheet, a Face ID prompt) is not leaving the app.
    if (nextState === 'background') {
      this.backgroundedAt = Date.now();
      return;
    }
    if (nextState !== 'active') return;

    const backgroundedAt = this.backgroundedAt;
    this.backgroundedAt = null;
    if (backgroundedAt === null) return;

    const now = Date.now();
    if (!isNewLoadAfterBackground(backgroundedAt, now)) return;
    if (this.lastLinkAt !== null && this.lastLinkAt >= backgroundedAt) {
      logger.log(LOG_TAG, 'Returned through a payment link, no new load');
      return;
    }
    logger.log(LOG_TAG, `New load after ${Math.round((now - backgroundedAt) / 1000)}s away`);
    this.setLoadState(true, false);
  };

  private setLoadState(loadPending: boolean, reminderShownThisLoad: boolean): void {
    if (this.loadPending === loadPending && this.reminderShownThisLoad === reminderShownThisLoad) {
      return;
    }
    this.loadPending = loadPending;
    this.reminderShownThisLoad = reminderShownThisLoad;
    this.observable.notify(this.getLoadState());
  }
}

export const backupReminderService = new BackupReminderService();
