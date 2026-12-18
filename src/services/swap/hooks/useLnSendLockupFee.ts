import { useEffect, useState } from 'react';
import { swapService } from '../SwapService';
import { logger } from '../../../utils/logger';

const LOG_TAG = 'useLnSendLockupFee';

/** Estimated lockup network fee. Undefined while loading or on failure. */
export function useLnSendLockupFee(lockupAmount: number | undefined): number | undefined {
  const [estimate, setEstimate] = useState<{ lockupAmount: number; fee: number }>();

  useEffect(() => {
    if (lockupAmount == null) return;
    let cancelled = false;
    swapService.estimateLightningLockupFee(lockupAmount).then(
      fee => {
        if (!cancelled) setEstimate({ lockupAmount, fee });
      },
      error => logger.warn(LOG_TAG, 'Lockup fee estimate failed:', error),
    );
    return () => {
      cancelled = true;
    };
  }, [lockupAmount]);

  // Keyed by amount so a fee estimated for the previous amount never shows against a new one.
  return estimate && estimate.lockupAmount === lockupAmount ? estimate.fee : undefined;
}
