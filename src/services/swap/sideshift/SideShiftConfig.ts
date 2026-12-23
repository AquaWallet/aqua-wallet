export const SIDESHIFT_CONFIG = {
  apiUrl: 'https://sideshift.ai/api/v2',

  affiliateId: 'PVmPh4Mp3',

  pollIntervalMs: 30_000,

  httpTimeoutMs: 30_000,

  /** Stored as percentage — divide by 100 for fraction. */
  serviceFeePercent: 0.9,

  quoteExpiryBufferMs: 5_000,

  walletDepositBufferMs: 60_000,
} as const;
