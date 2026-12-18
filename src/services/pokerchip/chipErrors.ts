import type { ErrorLocalizationContext, LocalizableError } from '../errors/LocalizableError';

export class ChipUnsupportedAddressError extends Error implements LocalizableError {
  constructor() {
    super('Scanned code is not a supported chip address');
    this.name = 'ChipUnsupportedAddressError';
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t('bitcoinChipUnsupportedAddress');
  }
}

/** The block explorer could not be reached, or answered with something unusable. */
export class ChipExplorerUnavailableError extends Error implements LocalizableError {
  // logger JSON.stringifies every argument into the exportable history; a #private field is not
  // an own enumerable property, so explorer text cannot leak that way.
  readonly #detail: string;

  constructor(detail: string) {
    super('Block explorer unavailable');
    this.name = 'ChipExplorerUnavailableError';
    this.#detail = detail;
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t('bitcoinChipExplorerUnavailable');
  }

  toLocalizedDetail(): string {
    return this.#detail;
  }
}

export class ChipUnknownAssetError extends Error implements LocalizableError {
  constructor(readonly liquidAssetId: string) {
    super(`Unknown Liquid asset ${liquidAssetId}`);
    this.name = 'ChipUnknownAssetError';
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t('bitcoinChipUnknownAsset');
  }

  toLocalizedDetail(): string {
    return this.liquidAssetId;
  }
}

/** The explorer reports no amount: the outputs are confidential, or carry no asset id. */
export class ChipUnreadableAmountError extends Error implements LocalizableError {
  constructor() {
    super('Chip amount is confidential');
    this.name = 'ChipUnreadableAmountError';
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t('bitcoinChipConfidentialAmount');
  }
}

/** The node itself refused the signed sweep, so this transaction is not in flight. */
export class ChipBroadcastRejectedError extends Error implements LocalizableError {
  // The node's raw reply; kept out of the log history for the reason given on #detail above.
  readonly #reason: string;

  constructor(reason: string) {
    super('Sweep was rejected by the network');
    this.name = 'ChipBroadcastRejectedError';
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
   * Whether another transaction already spends the chip's outputs. Read from the prose, not the
   * code: -25 is Core's generic bucket and -26 covers both a conflicting spend and a fee refusal,
   * while every reason that names a competing spend contains "missingorspent" or "conflict".
   */
  get isAlreadySpent(): boolean {
    return /missingorspent|conflict/i.test(this.#reason);
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t('bitcoinChipBroadcastRejected');
  }

  toLocalizedDetail(): string {
    return this.#reason;
  }
}

/**
 * The scanned code is not a private key we can read. None of the key errors carry a detail: it
 * renders into a copyable block, and the only value they could report is the key itself.
 */
export class ChipInvalidKeyError extends Error implements LocalizableError {
  constructor() {
    super('Scanned code is not a readable private key');
    this.name = 'ChipInvalidKeyError';
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t('bitcoinChipInvalidKey');
  }
}

export class ChipKeyAddressMismatchError extends Error implements LocalizableError {
  constructor() {
    super('Key does not control the chip address');
    this.name = 'ChipKeyAddressMismatchError';
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t('bitcoinChipKeyMismatch');
  }
}

/** A BIP38-encrypted key, which needs a passphrase the sweep does not ask for yet. */
export class ChipEncryptedKeyError extends Error implements LocalizableError {
  constructor() {
    super('Key is passphrase-protected');
    this.name = 'ChipEncryptedKeyError';
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t('bitcoinChipEncryptedKey');
  }
}

export class ChipSweepBelowDustError extends Error implements LocalizableError {
  constructor(readonly remaining: number) {
    super(`Sweep would leave ${remaining} sats, below the dust minimum`);
    this.name = 'ChipSweepBelowDustError';
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t('bitcoinChipSweepBelowDust');
  }
}

export class ChipSweepInsufficientFeeError extends Error implements LocalizableError {
  constructor() {
    super("Wallet L-BTC cannot cover a chip sweep's network fee");
    this.name = 'ChipSweepInsufficientFeeError';
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t('bitcoinChipSweepFeeFundsShort');
  }
}

export class ChipSweepFeeRaisedError extends Error implements LocalizableError {
  constructor() {
    super('Liquid sweep cost more than the fee shown');
    this.name = 'ChipSweepFeeRaisedError';
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t('bitcoinChipSweepFeeRaised');
  }
}

/** The key controls the chip, but through a script type the sweep cannot sign yet. */
export class ChipUnsupportedScriptTypeError extends Error implements LocalizableError {
  constructor(readonly scriptType: string) {
    super(`Unsupported chip script type ${scriptType}`);
    this.name = 'ChipUnsupportedScriptTypeError';
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t('bitcoinChipUnsupportedScriptType');
  }
}
