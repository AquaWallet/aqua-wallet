/**
 * A transport failure has to survive the provider error wrapper. If it is re-wrapped as a
 * generic quote failure on the way out, the caller can only report the provider by name —
 * which is how an offline user came to be told Changelly was at fault.
 */

import { NetworkUnavailableError } from '../../src/services/errors/NetworkUnavailableError';
import {
  classifyCrossChainError,
  classifyLightningSwapError,
  SwapProviderError,
  SwapProviderErrorCode,
} from '../../src/services/swap/errors';

describe('classifyCrossChainError', () => {
  it('passes a transport failure through instead of blaming the provider', () => {
    const offline = new NetworkUnavailableError('GET /quote could not reach the network');

    const classified = classifyCrossChainError(offline, {
      provider: 'Changelly',
      operation: 'quote',
    });

    expect(classified).toBe(offline);
  });

  it('still wraps a genuine provider failure with the provider name', () => {
    const classified = classifyCrossChainError(new Error('upstream exploded'), {
      provider: 'Changelly',
      operation: 'quote',
    });

    expect(classified).not.toBeInstanceOf(NetworkUnavailableError);
    expect(classified).toMatchObject({ provider: 'Changelly' });
  });
});

/**
 * The Lightning creation failure carries the same rule, for a different reason: the
 * provider's own sentence never crosses the FFI, so what the user must not see is the
 * native layer's debug rendering of it.
 */
describe('classifyLightningSwapError', () => {
  it('unwraps the debug rendering for the user, keeping the raw text for the log', () => {
    const native = new Error(
      'Failed to create submarine swap: kind=API, msg=HTTPStatusNotSuccess(400, Object ' +
        '{"error": String("service is out of liquidity for this amount")})',
    );

    const classified = classifyLightningSwapError(native, { provider: 'Indra' });

    expect(classified).toBeInstanceOf(SwapProviderError);
    const swapError = classified as SwapProviderError;
    expect(swapError.code).toBe(SwapProviderErrorCode.LIGHTNING_SWAP_CREATION_FAILED);
    expect(swapError.provider).toBe('Indra');
    // The raw dump survives on the error itself, which is what the log prints.
    expect(swapError.message).toBe(native.message);
    // The user gets the provider's sentence, not Rust's rendering of it.
    expect(swapError.toLocalizedDetail()).toBe(
      'service is out of liquidity for this amount (HTTP 400)',
    );
  });

  it('passes a transport failure through rather than blaming the provider', () => {
    const offline = new NetworkUnavailableError('POST /swap/submarine could not reach the network');

    expect(classifyLightningSwapError(offline, { provider: 'Indra' })).toBe(offline);
  });
});
