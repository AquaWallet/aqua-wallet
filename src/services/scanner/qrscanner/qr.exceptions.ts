import type { ErrorLocalizationContext, LocalizableError } from '../../errors/LocalizableError';
import type { SamRockLinkInvalidReason } from '../../samrock/samRockLink';

export class QrScannerInvalidQrParametersException extends Error implements LocalizableError {
  constructor(message = 'Invalid QR code parameters') {
    super(message);
    this.name = 'QrScannerInvalidQrParametersException';
    Object.setPrototypeOf(this, QrScannerInvalidQrParametersException.prototype);
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t('tryAgain');
  }
}

export class QrScannerUnsupportedAssetIdException extends QrScannerInvalidQrParametersException {
  constructor(message = 'Unsupported asset ID') {
    super(message);
    this.name = 'QrScannerUnsupportedAssetIdException';
    Object.setPrototypeOf(this, QrScannerUnsupportedAssetIdException.prototype);
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t('assetNotInList');
  }
}

/** Extends the invalid-parameters exception so the scanner's existing alert path handles it. */
export class QrScannerLnurlWithdrawDisabledException extends QrScannerInvalidQrParametersException {
  constructor(message = 'LNURL-withdraw is not enabled') {
    super(message);
    this.name = 'QrScannerLnurlWithdrawDisabledException';
    Object.setPrototypeOf(this, QrScannerLnurlWithdrawDisabledException.prototype);
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t('lnurlWithdrawNotSupported');
  }
}

export class QrScannerIncompatibleAssetIdException extends QrScannerInvalidQrParametersException {
  constructor(message = 'Incompatible asset') {
    super(message);
    this.name = 'QrScannerIncompatibleAssetIdException';
    Object.setPrototypeOf(this, QrScannerIncompatibleAssetIdException.prototype);
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t('qrScannerIncompatibleAsset');
  }
}

/** The message carries the reason only: the link itself must never reach a log line. */
export class QrScannerInvalidSamRockLinkException extends QrScannerInvalidQrParametersException {
  readonly reason: SamRockLinkInvalidReason;

  constructor(reason: SamRockLinkInvalidReason) {
    super(`Invalid SamRock link: ${reason}`);
    this.name = 'QrScannerInvalidSamRockLinkException';
    this.reason = reason;
    Object.setPrototypeOf(this, QrScannerInvalidSamRockLinkException.prototype);
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return this.reason === 'insecureScheme' ? t('samRockInsecureLink') : t('samRockInvalidLink');
  }
}
