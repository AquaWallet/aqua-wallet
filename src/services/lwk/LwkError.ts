import { connectionAwareHeadline, sampleDeviceOffline } from '../errors/connectionAwareHeadline';
import type { ErrorLocalizationContext, LocalizableError } from '../errors/LocalizableError';

/**
 * `wrapLwkError` first guesses a type from keywords in LWK's message, then lets an explicit
 * `context` argument override that guess — except `context: 'login'`, which still inspects the
 * message to tell an invalid mnemonic apart from an invalid descriptor.
 */
export enum LwkErrorType {
  NOT_INITIALIZED = 'NOT_INITIALIZED',
  NOT_LOGGED_IN = 'NOT_LOGGED_IN',
  SYNC_FAILED = 'SYNC_FAILED',
  INVALID_MNEMONIC = 'INVALID_MNEMONIC',
  INVALID_DESCRIPTOR = 'INVALID_DESCRIPTOR',
  ELECTRUM_CONNECTION_FAILED = 'ELECTRUM_CONNECTION_FAILED',
  SIGNING_FAILED = 'SIGNING_FAILED',
  BROADCAST_FAILED = 'BROADCAST_FAILED',
  PAYJOIN_FAILED = 'PAYJOIN_FAILED',
  CHIP_SWEEP_FAILED = 'CHIP_SWEEP_FAILED',
  UNKNOWN = 'UNKNOWN',
}

// UNKNOWN is included because the keyword guess above can miss a transport error.
const NETWORK_ERROR_TYPES: ReadonlySet<LwkErrorType> = new Set([
  LwkErrorType.ELECTRUM_CONNECTION_FAILED,
  LwkErrorType.SYNC_FAILED,
  LwkErrorType.BROADCAST_FAILED,
  LwkErrorType.PAYJOIN_FAILED,
  LwkErrorType.UNKNOWN,
]);

export class LwkServiceError extends Error implements LocalizableError {
  readonly type: LwkErrorType;
  readonly originalError?: Error;
  // From the connectivity service, not LWK's text: those are Rust strings that change between versions.
  readonly deviceOffline = sampleDeviceOffline();

  constructor(type: LwkErrorType, message: string, originalError?: Error) {
    super(message);
    this.name = 'LwkServiceError';
    this.type = type;
    this.originalError = originalError;

    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, LwkServiceError);
    }
  }

  toLocalizedMessage(ctx: ErrorLocalizationContext): string {
    return connectionAwareHeadline(ctx, this.deviceOffline && NETWORK_ERROR_TYPES.has(this.type));
  }

  toLocalizedDetail(): string | undefined {
    return this.message || undefined;
  }
}

// UniFFI errors carry only "LwkError.<Variant>" in `message`; LWK's own text is in `inner.msg`.
function lwkErrorText(error: unknown): string {
  const innerMsg = (error as { inner?: { msg?: unknown } } | null)?.inner?.msg;
  if (typeof innerMsg === 'string' && innerMsg) return innerMsg;
  return error instanceof Error ? error.message : String(error);
}

export function wrapLwkError(error: unknown, context?: string): LwkServiceError {
  const errorMessage = lwkErrorText(error);
  const originalError = error instanceof Error ? error : undefined;

  let type = LwkErrorType.UNKNOWN;

  const lowerMessage = errorMessage.toLowerCase();

  if (lowerMessage.includes('mnemonic') || lowerMessage.includes('bip39')) {
    type = LwkErrorType.INVALID_MNEMONIC;
  } else if (lowerMessage.includes('descriptor')) {
    type = LwkErrorType.INVALID_DESCRIPTOR;
  } else if (
    lowerMessage.includes('electrum') ||
    lowerMessage.includes('connection') ||
    lowerMessage.includes('timeout') ||
    lowerMessage.includes('network')
  ) {
    type = LwkErrorType.ELECTRUM_CONNECTION_FAILED;
  } else if (lowerMessage.includes('sign')) {
    type = LwkErrorType.SIGNING_FAILED;
  } else if (lowerMessage.includes('broadcast')) {
    type = LwkErrorType.BROADCAST_FAILED;
  } else if (lowerMessage.includes('sync')) {
    type = LwkErrorType.SYNC_FAILED;
  } else if (lowerMessage.includes('payjoin') || lowerMessage.includes('bip78')) {
    type = LwkErrorType.PAYJOIN_FAILED;
  }

  if (context === 'sync') {
    type = LwkErrorType.SYNC_FAILED;
  } else if (context === 'electrum') {
    type = LwkErrorType.ELECTRUM_CONNECTION_FAILED;
  } else if (context === 'login') {
    type = lowerMessage.includes('mnemonic')
      ? LwkErrorType.INVALID_MNEMONIC
      : LwkErrorType.INVALID_DESCRIPTOR;
  } else if (context === 'sign' || context === 'finalize') {
    type = LwkErrorType.SIGNING_FAILED;
  } else if (context === 'broadcast') {
    type = LwkErrorType.BROADCAST_FAILED;
  } else if (context === 'payjoin') {
    type = LwkErrorType.PAYJOIN_FAILED;
  } else if (context === 'chipSweep') {
    type = LwkErrorType.CHIP_SWEEP_FAILED;
  }

  return new LwkServiceError(type, errorMessage, originalError);
}
