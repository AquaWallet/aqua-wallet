import {
  applyBackupReminderSkip,
  isBackupReminderDue,
  type BackupReminderState,
} from '../../src/services/backup/backupReminder';

const NOW = 1_754_000_000_000;
const DAY = 24 * 60 * 60 * 1000;

const due: BackupReminderState = {
  hasReceivedFunds: true,
  isBackedUp: false,
  snoozedUntil: null,
  firstSkipAt: null,
};

test.each<[string, Partial<BackupReminderState>, boolean]>([
  ['funded, never snoozed', {}, true],
  ['no funds received', { hasReceivedFunds: false }, false],
  ['backed up', { isBackedUp: true }, false],
  ['snoozed', { snoozedUntil: NOW + 1 }, false],
  ['snooze ends now', { snoozedUntil: NOW }, true],
  ['deadline beyond any snooze (clock moved back)', { snoozedUntil: NOW + 30 * DAY + 1 }, true],
])('isBackupReminderDue: %s', (_, state, expected) => {
  expect(isBackupReminderDue({ ...due, ...state }, NOW)).toBe(expected);
});

test.each<[string, number | null, number, number | null]>([
  ['first skip', null, 7, NOW],
  ['second skip within 30 days resets the count', NOW - 7 * DAY, 30, null],
  ['window rolled past the first skip', NOW - 30 * DAY, 7, NOW],
  ['first skip in the future (clock moved back)', NOW + DAY, 7, NOW],
])('applyBackupReminderSkip: %s', (_, firstSkipAt, snoozeDays, nextFirstSkipAt) => {
  expect(applyBackupReminderSkip({ firstSkipAt }, NOW)).toEqual({
    snoozedUntil: NOW + snoozeDays * DAY,
    firstSkipAt: nextFirstSkipAt,
  });
});
