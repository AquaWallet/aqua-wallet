/**
 * Proxied through Ankara — the Ankara proxy injects the API key
 * server-side, so no client-side auth is needed here.
 */

export const CHANGELLY_CONFIG = {
  pollIntervalMs: 30_000,

  httpTimeoutMs: 30_000,

  quoteExpiryBufferMs: 5_000,
} as const;
