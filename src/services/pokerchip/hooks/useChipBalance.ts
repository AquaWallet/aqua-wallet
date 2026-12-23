import { useCallback, useEffect, useState } from 'react';

import { logger } from '../../../utils/logger';
import { chipService, type ChipBalance } from '../ChipService';
import { EsploraUnavailableError } from '../../esplora/esploraErrors';

const LOG_TAG = 'useChipBalance';

export interface UseChipBalanceResult {
  chip?: ChipBalance;
  error?: unknown;
  /**
   * Whether reading again can clear `error`. Only an explorer outage can; a code that is not a
   * chip, or a chip whose amount cannot be read, reads the same however often it is read.
   */
  canRetry: boolean;
  isLoading: boolean;
  /** Reads the chip again. Nothing from the previous read is returned meanwhile. */
  reread: () => void;
}

/** What one read of the chip produced, tagged with the read it belongs to. */
interface ChipRead {
  scanned: string;
  attempt: number;
  chip?: ChipBalance;
  error?: unknown;
}

export function useChipBalance(scanned: string): UseChipBalanceResult {
  const [attempt, setAttempt] = useState(0);
  const [read, setRead] = useState<ChipRead | undefined>();

  useEffect(() => {
    let cancelled = false;

    chipService
      .readChip(scanned)
      .then(chip => {
        if (!cancelled) setRead({ scanned, attempt, chip });
      })
      .catch(err => {
        logger.warn(LOG_TAG, 'Could not read chip', err);
        if (!cancelled) setRead({ scanned, attempt, error: err });
      });

    return () => {
      cancelled = true;
    };
  }, [scanned, attempt]);

  const reread = useCallback(() => setAttempt(n => n + 1), []);

  // Matched against the read in progress rather than cleared when that read starts: clearing in
  // the effect would leave one render with the old chip, which may be the one just swept.
  const current = read?.scanned === scanned && read.attempt === attempt ? read : undefined;
  const error = current?.error;

  return {
    chip: current?.chip,
    error,
    canRetry: error instanceof EsploraUnavailableError,
    isLoading: current === undefined,
    reread,
  };
}
