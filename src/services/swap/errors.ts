/**
 * Shared error type for swap providers (SideSwap, Lightning, Changelly, SideShift);
 * the central dispatcher (useErrorMessage) just delegates to it.
 */

import type { Asset } from '../wallet/types';
import type { LocalizableError, ErrorLocalizationContext } from '../errors/LocalizableError';
import { isLocalizableError } from '../errors/LocalizableError';
import { readableNativeError } from './nativeErrorText';
import { errorMessage } from '../errors/errorMessage';
import { NetworkUnavailableError } from '../errors/NetworkUnavailableError';
import { isInsufficientFundsError } from '../gdk/errors';
import { logger } from '../../utils/logger';

const LOG_TAG = 'CrossChainSwap';

/**
 * Error codes for structured swap provider errors.
 * Allows the UI to format user-friendly messages with amounts.
 */
export enum SwapProviderErrorCode {
  BELOW_MINIMUM = 'below_minimum',
  ABOVE_MAXIMUM = 'above_maximum',
  /** Provider/order-response failed validation — an HTTP 4xx via classifyCrossChainError, or a malformed SideSwap order echo (mismatched assets/amounts) caught locally */
  VALIDATION_ERROR = 'validation_error',
  INVALID_ADDRESS = 'invalid_address',
  PAIR_NOT_SUPPORTED = 'pair_not_supported',
  /** Provider/pair info unavailable (network/API down) */
  SERVICE_UNAVAILABLE = 'service_unavailable',
  /** The peg tx's on-chain network fee (not SideSwap's fee) exceeds the amount being pegged */
  PEG_FEE_EXCEEDS_AMOUNT = 'peg_fee_exceeds_amount',
  /** GDK reported insufficient funds while building the peg tx */
  PEG_INSUFFICIENT_FEE_BALANCE = 'peg_insufficient_fee_balance',
  /** Peg tx could not be created/signed/broadcast (generic) */
  PEG_TRANSACTION = 'peg_transaction',
  /** Not enough funds/UTXOs to build the atomic swap tx */
  SWAP_INSUFFICIENT_FUNDS = 'swap_insufficient_funds',
  /** Atomic swap execution failed (generic) */
  SWAP_EXECUTION_FAILED = 'swap_execution_failed',
  /** Server-returned swap order doesn't match the assets/amounts the user approved */
  SWAP_ORDER_MISMATCH = 'swap_order_mismatch',
  /** Swap provider's upload URL is not a trusted SideSwap origin */
  SWAP_UNTRUSTED_ENDPOINT = 'swap_untrusted_endpoint',
  /** Signed PSET's actual wallet effect doesn't match the approved swap order */
  SWAP_VERIFICATION_FAILED = 'swap_verification_failed',
  /** Cross-chain quote request failed (network/5xx/unexpected) */
  CROSS_CHAIN_QUOTE_FAILED = 'cross_chain_quote_failed',
  /** Cross-chain order creation failed (network/5xx/unexpected) */
  CROSS_CHAIN_ORDER_FAILED = 'cross_chain_order_failed',
  /** Cross-chain fixed-rate quote expired before order creation */
  CROSS_CHAIN_QUOTE_EXPIRED = 'cross_chain_quote_expired',
  /** The provider refused to create a Lightning swap (submarine or reverse). */
  LIGHTNING_SWAP_CREATION_FAILED = 'lightning_swap_creation_failed',
}

/**
 * Structured error from a swap provider.
 * Carries machine-readable context (min/max amounts, asset) so it can render a
 * user-friendly, localized message via toLocalizedMessage().
 */
export class SwapProviderError extends Error implements LocalizableError {
  readonly code: SwapProviderErrorCode;
  readonly asset?: Asset;
  readonly minAmount?: number;
  readonly maxAmount?: number;
  /** Provider display name (e.g. 'SideShift', 'Changelly') — used by the cross-chain codes. */
  readonly provider?: string;

  constructor(params: {
    code: SwapProviderErrorCode;
    message: string;
    asset?: Asset;
    minAmount?: number;
    maxAmount?: number;
    provider?: string;
  }) {
    super(params.message);
    this.name = 'SwapProviderError';
    this.code = params.code;
    this.asset = params.asset;
    this.minAmount = params.minAmount;
    this.maxAmount = params.maxAmount;
    this.provider = params.provider;
  }

  toLocalizedMessage({ t, formatCrypto }: ErrorLocalizationContext): string {
    switch (this.code) {
      case SwapProviderErrorCode.BELOW_MINIMUM:
        return this.minAmount != null && this.asset
          ? t('errorSwapAmountTooLow', { amount: formatCrypto(this.minAmount, this.asset) })
          : t('sendBelowMinimumAmount');
      case SwapProviderErrorCode.ABOVE_MAXIMUM:
        return this.maxAmount != null && this.asset
          ? t('errorSwapAmountTooHigh', { amount: formatCrypto(this.maxAmount, this.asset) })
          : t('errorSwapFailed');
      case SwapProviderErrorCode.INVALID_ADDRESS:
        return t('errorSwapInvalidAddress');
      case SwapProviderErrorCode.PAIR_NOT_SUPPORTED:
        return t('errorSwapPairNotSupported');
      case SwapProviderErrorCode.SERVICE_UNAVAILABLE:
        return t('errorBoltzPairInfo');
      case SwapProviderErrorCode.VALIDATION_ERROR:
        // Localized headline; the raw 4xx message stays in toLocalizedDetail().
        return t('errorSwapFailed');
      case SwapProviderErrorCode.PEG_FEE_EXCEEDS_AMOUNT:
        return t('pegErrorFeeExceedAmount');
      case SwapProviderErrorCode.PEG_INSUFFICIENT_FEE_BALANCE:
        return t('insufficientBalanceToCoverFees');
      case SwapProviderErrorCode.PEG_TRANSACTION:
        return t('pegErrorTransaction');
      case SwapProviderErrorCode.SWAP_INSUFFICIENT_FUNDS:
        return t('errorInsufficientFunds');
      case SwapProviderErrorCode.SWAP_EXECUTION_FAILED:
        return t('errorSwapFailed');
      case SwapProviderErrorCode.SWAP_ORDER_MISMATCH:
      case SwapProviderErrorCode.SWAP_UNTRUSTED_ENDPOINT:
      case SwapProviderErrorCode.SWAP_VERIFICATION_FAILED:
        return t('errorSwapFailed');
      case SwapProviderErrorCode.CROSS_CHAIN_QUOTE_FAILED:
        return this.provider
          ? t('errorSwapQuoteFailed', { provider: this.provider })
          : t('errorSwapFailed');
      case SwapProviderErrorCode.CROSS_CHAIN_ORDER_FAILED:
      case SwapProviderErrorCode.LIGHTNING_SWAP_CREATION_FAILED:
        return this.provider
          ? t('errorSwapOrderFailed', { provider: this.provider })
          : t('errorSwapFailed');
      case SwapProviderErrorCode.CROSS_CHAIN_QUOTE_EXPIRED:
        return t('errorSwapQuoteExpired');
    }
    // Exhaustive: a new SwapProviderErrorCode without a case above fails to compile here.
    const _exhaustive: never = this.code;
    return _exhaustive;
  }

  toLocalizedDetail(): string | undefined {
    if (
      this.code === SwapProviderErrorCode.VALIDATION_ERROR ||
      this.code === SwapProviderErrorCode.INVALID_ADDRESS ||
      this.code === SwapProviderErrorCode.PEG_TRANSACTION ||
      this.code === SwapProviderErrorCode.SWAP_EXECUTION_FAILED ||
      this.code === SwapProviderErrorCode.SWAP_ORDER_MISMATCH ||
      this.code === SwapProviderErrorCode.SWAP_UNTRUSTED_ENDPOINT ||
      this.code === SwapProviderErrorCode.SWAP_VERIFICATION_FAILED ||
      this.code === SwapProviderErrorCode.CROSS_CHAIN_QUOTE_FAILED ||
      this.code === SwapProviderErrorCode.CROSS_CHAIN_ORDER_FAILED ||
      this.code === SwapProviderErrorCode.LIGHTNING_SWAP_CREATION_FAILED
    ) {
      return readableNativeError(this.message);
    }
    return undefined;
  }
}

export function classifyPegError(error: unknown): SwapProviderError {
  if (error instanceof SwapProviderError) {
    return error;
  }
  const raw = errorMessage(error);
  if (isInsufficientFundsError(error)) {
    return new SwapProviderError({
      code: SwapProviderErrorCode.PEG_INSUFFICIENT_FEE_BALANCE,
      message: raw,
    });
  }
  return new SwapProviderError({ code: SwapProviderErrorCode.PEG_TRANSACTION, message: raw });
}

/**
 * A self-localizing error passes through; anything else is wrapped under
 * `code`, with its raw text kept as the message for the log and the detail.
 */
export function wrapSwapError(
  error: unknown,
  wrap: { code: SwapProviderErrorCode; provider?: string },
): LocalizableError {
  if (isLocalizableError(error)) {
    return error;
  }
  return new SwapProviderError({
    code: wrap.code,
    message: errorMessage(error),
    provider: wrap.provider,
  });
}

export function classifyAtomicSwapError(error: unknown): LocalizableError {
  return wrapSwapError(error, { code: SwapProviderErrorCode.SWAP_EXECUTION_FAILED });
}

/**
 * Classify a Lightning swap the provider refused to create.
 *
 * The provider's own sentence cannot be recovered here: rust-boltz flattens the
 * status and the body into one string with `format!("{:?}")` before the value
 * crosses the FFI, and the FFI error carries only `kind` and `msg`. So the raw
 * text stays where it is useful - the log and the expandable detail - and the
 * user is told, in their language, which provider refused.
 */
export function classifyLightningSwapError(
  error: unknown,
  context: { provider?: string } = {},
): LocalizableError {
  return wrapSwapError(error, {
    code: SwapProviderErrorCode.LIGHTNING_SWAP_CREATION_FAILED,
    provider: context.provider,
  });
}

/**
 * Structural check for the two cross-chain HTTP client error shapes
 * (ChangellyHttpError/SideShiftHttpError) without importing either provider's
 * client module into this provider-agnostic file.
 */
interface HttpErrorLike {
  status: number;
  message: string;
}

function isHttpErrorLike(error: unknown): error is HttpErrorLike {
  return (
    typeof error === 'object' &&
    error !== null &&
    typeof (error as { status?: unknown }).status === 'number' &&
    typeof (error as { message?: unknown }).message === 'string'
  );
}

/**
 * Classify a cross-chain (SideShift/Changelly) provider error into a localized
 * SwapProviderError. Already-classified errors (e.g. the min/max pre-checks
 * thrown earlier in the same try block) pass through unchanged; everything
 * else falls back to an operation-specific, provider-named generic message.
 */
export function classifyCrossChainError(
  error: unknown,
  params: { provider: string; operation: 'quote' | 'orderCreation' },
): SwapProviderError | NetworkUnavailableError {
  // Naming the provider on a transport failure would blame whichever one we happened to
  // try last for a request that never left the device.
  if (error instanceof SwapProviderError || error instanceof NetworkUnavailableError) {
    return error;
  }
  const raw = errorMessage(error);
  if (isHttpErrorLike(error) && error.status >= 400 && error.status < 500) {
    return new SwapProviderError({
      code: raw.toLowerCase().includes('address')
        ? SwapProviderErrorCode.INVALID_ADDRESS
        : SwapProviderErrorCode.VALIDATION_ERROR,
      message: raw,
    });
  }
  return new SwapProviderError({
    code:
      params.operation === 'quote'
        ? SwapProviderErrorCode.CROSS_CHAIN_QUOTE_FAILED
        : SwapProviderErrorCode.CROSS_CHAIN_ORDER_FAILED,
    message: raw,
    provider: params.provider,
  });
}

/**
 * Runs `fn`, classifying (and logging) any thrown error via classifyCrossChainError.
 * Single home for the try/catch all swap providers need
 * around their getQuote/executeSwap bodies, no need to repeat the same code in each provider.
 */
export async function withCrossChainErrorHandling<T>(
  params: { provider: string; operation: 'quote' | 'orderCreation' },
  fn: () => Promise<T>,
): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    const classified = classifyCrossChainError(error, params);
    logger.error(LOG_TAG, `${params.provider} ${params.operation} failed:`, classified.message);
    throw classified;
  }
}
