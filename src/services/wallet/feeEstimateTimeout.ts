/**
 * Timeout guard for the legs of a send-fee estimate: GDK's dry-run transaction creation, and
 * the SideSwap Taxi price, which reads LWK's UTXOs through a serial queue.
 *
 * - GdkService.pollAuthHandler has no timeout — if the native GDK bridge keeps returning
 *   `CALL` status (or a single native call hangs), the fee-estimate promise never resolves
 *   or rejects, leaving the send-review screen stuck with no error and no way to retry.
 * - This wraps the fee-estimate call with a bound, mirroring the existing withElectrumTimeout
 *   pattern (src/services/settings/electrumServerSettings.ts).
 */

import type { LocalizableError, ErrorLocalizationContext } from '../errors/LocalizableError';

/**
 * GDK polls its auth handler every 100ms (GdkService.pollAuthHandler), so 20s
 * is 200 poll cycles — generous for a fee estimate, which is mostly local
 * UTXO selection over an already-synced wallet.
 */
export const FEE_ESTIMATE_TIMEOUT_MS = 20_000;

export class FeeEstimateTimeoutError extends Error implements LocalizableError {
  constructor() {
    super('Fee estimate timed out');
    this.name = 'FeeEstimateTimeoutError';
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t('errorFeeEstimationTimedOut');
  }
}

export async function withFeeEstimateTimeout<T>(promise: Promise<T>): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  // If the raw promise loses the race and rejects later, nothing else consumes
  // that rejection — swallow it here so it doesn't surface as an unhandled
  // rejection warning once we've already told the caller it timed out.
  promise.catch(() => {});
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timeoutId = setTimeout(
          () => reject(new FeeEstimateTimeoutError()),
          FEE_ESTIMATE_TIMEOUT_MS,
        );
      }),
    ]);
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
  }
}
