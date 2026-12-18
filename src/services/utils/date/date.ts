import i18n, { t } from '../../../i18n';
import type { AutoLockDuration } from '../../settings/types';

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;

const FALLBACK_LOCALE = 'en-US';

// The app's Serbian copy is written in Latin script, while Intl's default `sr` is Cyrillic.
const INTL_LOCALE_OVERRIDES: ReadonlyMap<string, string> = new Map([['sr', 'sr-Latn']]);

// Month and weekday names follow the app language, not the device locale.
export function formatLocalized(
  date: Date,
  options: Intl.DateTimeFormatOptions,
  method: 'toLocaleString' | 'toLocaleDateString' = 'toLocaleString',
): string {
  try {
    return date[method](INTL_LOCALE_OVERRIDES.get(i18n.language) ?? i18n.language, options);
  } catch {
    return date[method](FALLBACK_LOCALE, options);
  }
}

export const MS_PER_HOUR = 60 * 60 * 1000;
export const MS_PER_DAY = 24 * MS_PER_HOUR;
export const MS_PER_YEAR = 365 * MS_PER_DAY;

// Absolute calendar-day index. Date.UTC so DST offsets in the local timestamp can't skew it.
export const epochDayIndex = (d: Date): number =>
  Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / MS_PER_DAY;

// Axis-tick builders.
// Every app language writes a 24-hour time as HH:mm, so it is built by hand: the device locale
// cannot change it, and no Intl engine can render midnight as 24:00.
export const formatTimeHHmm = (d: Date): string =>
  `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
// The language orders day and month itself: "19 oct." in French, "Oct 19" in English, "10月19日" in Chinese.
export const formatDayMonth = (d: Date): string =>
  formatLocalized(d, { day: 'numeric', month: 'short' }, 'toLocaleDateString');
export const formatMonthShort = (d: Date): string =>
  formatLocalized(d, { month: 'short' }, 'toLocaleDateString');
export const formatYear = (d: Date): string => d.getFullYear().toString();

export function formatExpirationDate(timestamp: number): string {
  return formatLocalized(
    new Date(timestamp),
    { year: 'numeric', month: 'short', day: 'numeric' },
    'toLocaleDateString',
  );
}

export function formatTransactionDate(timestamp: number): string {
  // Always 24-hour by product decision; only month names and field order follow the language.
  return formatLocalized(new Date(timestamp), {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: false,
  });
}

// A time from another day carries its date, so it can't pass for today's.
export function formatTimeOrDate(timestamp: number): string {
  const date = new Date(timestamp);
  return epochDayIndex(date) === epochDayIndex(new Date())
    ? formatTimeHHmm(date)
    : formatTransactionDate(timestamp);
}

export function formatCountdown(seconds: number, options?: { zeroAsCountdown?: boolean }): string {
  if (seconds <= 0 && !options?.zeroAsCountdown) return t('expired');
  seconds = Math.max(0, seconds);
  const pad = (value: number) => value.toString().padStart(2, '0');

  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;

  if (days > 0) return `${days}:${pad(hours)}:${pad(minutes)}:${pad(secs)}`;
  if (hours > 0) return `${hours}:${pad(minutes)}:${pad(secs)}`;
  return `${minutes}:${pad(secs)}`;
}

export function formatDuration(seconds: number): string {
  if (seconds <= 0) return t('expired');

  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / SECONDS_PER_HOUR);
  const minutes = Math.floor((seconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);

  if (days > 0) return t('durationDaysHoursMinutes', { days, hours, minutes });
  if (hours > 0) return t('durationHoursMinutes', { hours, minutes });
  if (minutes > 0) return t('durationMinutes', { minutes });
  return t('durationSeconds', { seconds });
}

export function formatTimeAgo(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = epochDayIndex(now) - epochDayIndex(date);

  if (diffDays <= 0) {
    if (diffMins < 1) return t('dateJustNow');
    if (diffMins < 60) return t('dateMinutesAgo', { count: diffMins });
    return t('dateHoursAgo', { count: diffHours });
  }
  if (diffDays === 1) return t('dateYesterday');
  if (diffDays < 7) return t('dateDaysAgo', { count: diffDays });

  return formatLocalized(
    date,
    {
      month: 'short',
      day: 'numeric',
      year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
    },
    'toLocaleDateString',
  );
}

export function formatAutoLockDuration(duration: AutoLockDuration): string {
  if (duration === 0) return t('autoLockDurationImmediately');
  if (duration < SECONDS_PER_MINUTE) return t('autoLockDurationSeconds', { count: duration });
  if (duration < SECONDS_PER_HOUR) {
    return t('autoLockDurationMinutes', { count: duration / SECONDS_PER_MINUTE });
  }
  return t('autoLockDurationHours', { count: duration / SECONDS_PER_HOUR });
}
