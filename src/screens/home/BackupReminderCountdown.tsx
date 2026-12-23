import React, { useEffect, useState } from 'react';
import { AquaText } from '../../components/Text/AquaText';
import { useAquaTheme } from '../../theme/theme';
import { getBackupReminderCountdown, useTranslation } from '../../services';

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const formatDaysHoursMinutes = (ms: number): string => {
  // Rounded up to a whole minute, so 0:00:00 shows only once the reminder is due.
  const roundedMs = Math.ceil(ms / MINUTE_MS) * MINUTE_MS;
  const days = Math.floor(roundedMs / DAY_MS);
  const hours = Math.floor((roundedMs % DAY_MS) / HOUR_MS);
  const minutes = Math.floor((roundedMs % HOUR_MS) / MINUTE_MS);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${days}:${pad(hours)}:${pad(minutes)}`;
};

interface BackupReminderCountdownProps {
  isBackedUp: boolean;
  hasReceivedFunds: boolean;
  snoozedUntil: number | null;
  firstSkipAt: number | null;
}

export const BackupReminderCountdown: React.FC<BackupReminderCountdownProps> = props => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const [now, setNow] = useState(Date.now);
  const { isBackedUp, hasReceivedFunds, snoozedUntil, firstSkipAt } = props;

  useEffect(() => {
    setNow(Date.now());
  }, [isBackedUp, hasReceivedFunds, snoozedUntil, firstSkipAt]);

  const countdown = getBackupReminderCountdown(props, now);
  const remainingMs = countdown.status === 'pending' ? countdown.remainingMs : 0;

  // Wake when the shown minute changes, not on a fixed interval, so the label never lags a minute.
  useEffect(() => {
    if (remainingMs <= 0) return;
    const timer = setTimeout(() => setNow(Date.now()), (remainingMs % MINUTE_MS || MINUTE_MS) + 1);
    return () => clearTimeout(timer);
  }, [remainingMs]);

  const text =
    countdown.status === 'backedUp'
      ? t('backupReminderCountdownBackedUp')
      : countdown.status === 'noFunds'
      ? t('backupReminderCountdownNoFunds')
      : formatDaysHoursMinutes(remainingMs);

  return <AquaText.caption1SemiBold text={text} style={{ color: theme.colors.textSecondary }} />;
};
