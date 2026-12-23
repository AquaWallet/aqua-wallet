const DAY_MS = 24 * 60 * 60 * 1000;

const BACKUP_REMINDER_FIRST_SNOOZE_MS = 7 * DAY_MS;
const BACKUP_REMINDER_SECOND_SNOOZE_MS = 30 * DAY_MS;
const BACKUP_REMINDER_SKIP_WINDOW_MS = 30 * DAY_MS;
const BACKUP_REMINDER_NEW_LOAD_AFTER_MS = 5 * 60 * 1000;

export interface BackupReminderState {
  hasReceivedFunds: boolean;
  isBackedUp: boolean;
  snoozedUntil: number | null;
  /** The skip still waiting for a second one inside the window; null once the count resets. */
  firstSkipAt: number | null;
}

interface BackupReminderSkip {
  snoozedUntil: number;
  firstSkipAt: number | null;
}

export function isBackupReminderDue(state: BackupReminderState, now: number): boolean {
  if (!state.hasReceivedFunds || state.isBackedUp) return false;
  if (state.snoozedUntil === null) return true;
  // A deadline beyond any snooze means the clock moved back; honouring it could mute it for years.
  if (state.snoozedUntil - now > BACKUP_REMINDER_SECOND_SNOOZE_MS) return true;
  return now >= state.snoozedUntil;
}

export function applyBackupReminderSkip(
  state: Pick<BackupReminderState, 'firstSkipAt'>,
  now: number,
): BackupReminderSkip {
  const sinceFirstSkip = state.firstSkipAt === null ? null : now - state.firstSkipAt;
  const isSecondSkip =
    sinceFirstSkip !== null &&
    sinceFirstSkip >= 0 &&
    sinceFirstSkip < BACKUP_REMINDER_SKIP_WINDOW_MS;

  if (isSecondSkip) {
    return { snoozedUntil: now + BACKUP_REMINDER_SECOND_SNOOZE_MS, firstSkipAt: null };
  }
  return { snoozedUntil: now + BACKUP_REMINDER_FIRST_SNOOZE_MS, firstSkipAt: now };
}

export function isNewLoadAfterBackground(backgroundedAt: number, now: number): boolean {
  return now - backgroundedAt >= BACKUP_REMINDER_NEW_LOAD_AFTER_MS;
}

export type BackupReminderCountdown =
  | { status: 'backedUp' }
  | { status: 'noFunds' }
  | { status: 'pending'; remainingMs: number };

export function getBackupReminderCountdown(
  state: BackupReminderState,
  now: number,
): BackupReminderCountdown {
  if (state.isBackedUp) return { status: 'backedUp' };
  if (!state.hasReceivedFunds) return { status: 'noFunds' };
  if (isBackupReminderDue(state, now) || state.snoozedUntil === null) {
    return { status: 'pending', remainingMs: 0 };
  }
  return { status: 'pending', remainingMs: state.snoozedUntil - now };
}
