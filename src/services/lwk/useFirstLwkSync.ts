import { useCallback, useEffect, useState } from 'react';

import { logger } from '../../utils/logger';
import { useLwk } from './useLwk';

const LOG_TAG = 'useFirstLwkSync';

export interface FirstLwkSync {
  awaiting: boolean;
  failure: { cause: unknown } | undefined;
  retry: () => void;
}

export function useFirstLwkSync(enabled: boolean): FirstLwkSync {
  const { walletState, syncWallet } = useLwk();
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState<{ attempt: number; cause: unknown }>();

  const awaiting = walletState?.hasSyncedOnce === false;

  useEffect(() => {
    setFailed(undefined);
    if (!enabled || !awaiting) return;
    let superseded = false;
    logger.info(LOG_TAG, 'Asking for the first LWK sync');
    syncWallet().catch(cause => {
      logger.error(LOG_TAG, 'First LWK sync failed:', cause);
      if (!superseded) setFailed({ attempt, cause });
    });
    return () => {
      superseded = true;
    };
  }, [enabled, awaiting, attempt]);

  const retry = useCallback(() => setAttempt(n => n + 1), []);

  return {
    awaiting,
    failure: awaiting && failed?.attempt === attempt ? failed : undefined,
    retry,
  };
}
