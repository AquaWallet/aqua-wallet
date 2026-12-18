/**
 * Splits the validation result (gates Next) from error visibility: the error shows only once the
 * value is committed (blur / paste / scan / deep link), never while typing.
 */

export interface SendAddressErrorState {
  error: string | null;
  /** Errors surface only after the value is committed. */
  committed: boolean;
  valid: boolean;
  /** Identifies validation results for the current value. */
  seq: number;
}

export type SendAddressErrorEvent =
  | { type: 'change'; committed: boolean; seq: number }
  | { type: 'validated'; seq: number; valid: boolean; error: string | null }
  | { type: 'commit' };

export const initialSendAddressErrorState: SendAddressErrorState = {
  error: null,
  committed: false,
  valid: false,
  seq: 0,
};

export function reduceSendAddressError(
  state: SendAddressErrorState,
  event: SendAddressErrorEvent,
): SendAddressErrorState {
  switch (event.type) {
    case 'change':
      return { error: null, committed: event.committed, valid: false, seq: event.seq };
    case 'validated':
      if (event.seq !== state.seq) return state;
      return { ...state, error: event.error, valid: event.valid };
    case 'commit':
      return { ...state, committed: true };
  }
}

export function isSendAddressErrorVisible(state: SendAddressErrorState): boolean {
  return state.committed && state.error !== null;
}
