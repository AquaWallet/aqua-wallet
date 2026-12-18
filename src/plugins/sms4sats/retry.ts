import { exponentialDelayMs } from '../../services/swap/transport/backoff';

export function retryDelay(attempt: number): number {
  return exponentialDelayMs(500, 3000, attempt - 1);
}

export function abortError(): Error {
  return Object.assign(new Error('SMS4Sats request cancelled'), { name: 'AbortError' });
}

export function waitForRetry(delay: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, delay);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
