/**
 * Where a settlement attempt failed, relative to the moment the signed
 * transaction left the device.
 *
 * This distinction is the whole safety of a refund retry. A cooperative and a
 * non-cooperative refund are two different transactions spending the same
 * lockup outpoint, so re-signing after a failure whose outcome is unknown is an
 * attempted double spend. Only a failure that provably happened BEFORE the hex
 * was handed over may be retried by signing again.
 */

/** Failed while producing the transaction. Nothing was broadcast. */
export class LnSwapSignError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'LnSwapSignError';
  }
}

/**
 * Failed at or after handing the transaction over. The broadcast may have
 * landed: the request can have reached the provider and the response been lost.
 */
export class LnSwapBroadcastError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'LnSwapBroadcastError';
  }
}

/** No lockup on the wallet's Electrum yet. Nothing signed; retry later. */
export class LnSwapLockupNotFoundError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'LnSwapLockupNotFoundError';
  }
}

/** The lockup is not what the provider promised. Nothing signed, preimage not revealed; never retry. */
export class LnSwapLockupRejectedError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'LnSwapLockupRejectedError';
  }
}

/** The saved key or preimage cannot settle the swap. Nothing restored or signed; never retry. */
export class LnSwapSecretsMismatchError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'LnSwapSecretsMismatchError';
  }
}

/**
 * The broadcast succeeded and the work after it did not - persisting the txid,
 * say. Carries the txid so the caller can finish what the transaction started.
 */
export class LnSwapPostBroadcastError extends Error {
  constructor(message: string, readonly txid: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'LnSwapPostBroadcastError';
  }
}
