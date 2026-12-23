import { errorForLog } from '../../utils/logger';
import type { ErrorLocalizationContext, LocalizableError } from '../errors/LocalizableError';

export class EsploraUnavailableError extends Error implements LocalizableError {
  // logger JSON.stringifies every argument into the exportable history; a #private field is not
  // an own enumerable property, so explorer text cannot leak that way.
  readonly #detail: string;

  constructor(detail: string) {
    super('Block explorer unavailable');
    this.name = 'EsploraUnavailableError';
    this.#detail = detail;
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t('bitcoinChipExplorerUnavailable');
  }

  toLocalizedDetail(): string {
    return this.#detail;
  }
}

export class EsploraBroadcastRejectedError extends Error implements LocalizableError {
  readonly #reason: string;

  constructor(reason: string) {
    super('Transaction was rejected by the network');
    this.name = 'EsploraBroadcastRejectedError';
    this.#reason = reason;
  }

  /** Esplora replies `sendrawtransaction RPC error -25: bad-txns-inputs-missingorspent`. */
  get code(): number | undefined {
    const match = this.#reason.match(/RPC error:?\s*(?:\{\s*"code"\s*:\s*)?(-?\d+)/);
    return match ? Number(match[1]) : undefined;
  }

  /** RPC_VERIFY_ALREADY_IN_CHAIN: the transaction we sent is already mined. */
  get isAlreadyInChain(): boolean {
    return this.code === -27;
  }

  /**
   * Whether another transaction already spends the inputs. Read from the prose, not the code: -25
   * is Core's generic bucket and -26 covers both a conflicting spend and a fee refusal, while
   * every reason that names a competing spend contains "missingorspent" or "conflict".
   */
  get isAlreadySpent(): boolean {
    return /missingorspent|conflict/i.test(this.#reason);
  }

  /** The node already holds the transaction we sent, unconfirmed. */
  get isAlreadyInMempool(): boolean {
    return /txn-already-(in-mempool|known)/i.test(this.#reason);
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t('bitcoinChipBroadcastRejected');
  }

  toLocalizedDetail(): string {
    return this.#reason;
  }
}

/** The unavailable error keeps its reason off `.message`; it is our own wording, safe to log. */
export function esploraErrorForLog(error: unknown): string {
  return error instanceof EsploraUnavailableError
    ? `${errorForLog(error)} (${error.toLocalizedDetail()})`
    : errorForLog(error);
}
