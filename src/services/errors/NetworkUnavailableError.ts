import type { LocalizableError, ErrorLocalizationContext } from './LocalizableError';
import { connectionAwareHeadline, sampleDeviceOffline } from './connectionAwareHeadline';

/**
 * The request never reached a server, so there is no status to classify.
 *
 * This says nothing about whose fault that is: a dead host, a DNS failure and a flight-mode
 * device are indistinguishable here, so the headline asks the connectivity service.
 */
export class NetworkUnavailableError extends Error implements LocalizableError {
  readonly deviceOffline = sampleDeviceOffline();

  constructor(message: string) {
    super(message);
    this.name = 'NetworkUnavailableError';
  }

  toLocalizedMessage(ctx: ErrorLocalizationContext): string {
    return connectionAwareHeadline(ctx, this.deviceOffline);
  }

  toLocalizedDetail(): string | undefined {
    return this.message || undefined;
  }
}

export function isNetworkUnavailableError(error: unknown): error is NetworkUnavailableError {
  return error instanceof NetworkUnavailableError;
}

/**
 * `fetch` itself rejects only when no response was obtained, which is exactly the transport
 * failure worth telling the user about. Callers keep their own handling for everything that
 * happens once a response exists. An AbortError is re-thrown untouched so caller-owned
 * timeout handling still sees it.
 */
export async function fetchOrThrowNetworkUnavailable(
  url: string,
  init: RequestInit,
  label: string,
): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw error;
    }
    const detail = error instanceof Error ? error.message : String(error);
    throw new NetworkUnavailableError(`${label} could not reach the network: ${detail}`);
  }
}
