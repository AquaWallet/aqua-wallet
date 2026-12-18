import { useEffect, useState } from 'react';
import {
  backupReminderService,
  type BackupReminderLoadState,
  type BackupReminderService,
} from '../BackupReminderService';

export interface UseBackupReminderResult extends BackupReminderLoadState {
  takeLoadDecision: BackupReminderService['takeLoadDecision'];
  endLoad: BackupReminderService['endLoad'];
  recordSkip: BackupReminderService['recordSkip'];
}

export function useBackupReminder(): UseBackupReminderResult {
  const [loadState, setLoadState] = useState(() => backupReminderService.getLoadState());

  useEffect(() => backupReminderService.subscribe(setLoadState), []);

  const { takeLoadDecision, endLoad, recordSkip } = backupReminderService;
  return { ...loadState, takeLoadDecision, endLoad, recordSkip };
}
