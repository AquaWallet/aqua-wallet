import { logger } from '../../../utils/logger';
import { addressValidatorService } from '../../address/AddressValidatorService';
import { AddressParseFailureReason } from '../../address/types';
import { Asset } from '../../wallet/types';
import type { ParsedAddress } from '../../address/types';
import { featureFlagsService } from '../../settings/FeatureFlagsService';
import { FeatureFlagKeys } from '../../settings/keys';
import { looksLikeSamRockLink, parseSamRockLink } from '../../samrock/samRockLink';
import {
  QrScannerPopResult,
  QrScannerPopSendResult,
  QrScannerPopEmptyResult,
  QrScannerPopLnurlWithdrawResult,
  QrScannerPopSamRockResult,
  QrScannerResultType,
} from './qr.types';
import {
  QrScannerInvalidQrParametersException,
  QrScannerUnsupportedAssetIdException,
  QrScannerIncompatibleAssetIdException,
  QrScannerLnurlWithdrawDisabledException,
  QrScannerInvalidSamRockLinkException,
} from './qr.exceptions';

const LOG_TAG = 'QrScannerService';

class QrScannerService {
  async parseQrAddressScan(value: string | null, asset?: Asset): Promise<QrScannerPopResult> {
    if (!value) {
      const result: QrScannerPopEmptyResult = {
        type: QrScannerResultType.EMPTY,
      };
      return result;
    }

    const input = value.trim();

    if (looksLikeSamRockLink(input)) {
      return this.parseSamRockScan(input, asset);
    }

    logger.log(LOG_TAG, `Parsing QR scan, asset: ${asset?.id ?? 'auto-detect'}`);

    if (asset) {
      const parsedInput = await this.parseOrThrowInvalid(input, asset);

      const result: QrScannerPopSendResult = {
        type: QrScannerResultType.SEND,
        parsedAddress: parsedInput,
      };
      logger.log(LOG_TAG, `Scanner result: send (${parsedInput.assetId})`);
      return result;
    }

    // TODO: Add app link parsing here (sideswap://, aqua://) when AppLinkService is implemented

    const parsedInput = await this.parseOrThrowInvalid(input);

    if (!parsedInput.assetId) {
      throw new QrScannerInvalidQrParametersException();
    }

    // Only auto-detect redeems a voucher. Scanned inside a send flow (the `asset` branch
    // above) it stays a send, so the address field can explain it is not a destination.
    if (parsedInput.lnurlWithdrawParams) {
      if (!(await featureFlagsService.getFlag(FeatureFlagKeys.lnurlWithdrawEnabled, false))) {
        throw new QrScannerLnurlWithdrawDisabledException();
      }

      const result: QrScannerPopLnurlWithdrawResult = {
        type: QrScannerResultType.LNURL_WITHDRAW,
        withdrawParams: parsedInput.lnurlWithdrawParams,
      };
      logger.log(LOG_TAG, 'Scanner result: LNURL-withdraw voucher');
      return result;
    }

    const result: QrScannerPopSendResult = {
      type: QrScannerResultType.SEND,
      parsedAddress: parsedInput,
    };
    logger.log(LOG_TAG, `Scanner result: send (auto-detected ${parsedInput.assetId})`);
    return result;
  }

  // Keyed on the pinned asset, not on the scanner's `source`: an asset-pinned scanner is also
  // opened with source 'home'.
  private parseSamRockScan(input: string, asset?: Asset): QrScannerPopSamRockResult {
    if (asset) {
      logger.warn(LOG_TAG, 'SamRock link scanned while an asset is pinned');
      throw new QrScannerInvalidQrParametersException();
    }

    const link = parseSamRockLink(input);
    if (link.kind !== 'ok') {
      // The caller checked looksLikeSamRockLink, so the parser contract leaves only 'invalid'
      // here; 'notSamRock' is folded in so it can never fall through into address parsing.
      const reason = link.kind === 'invalid' ? link.reason : 'malformed';
      logger.warn(LOG_TAG, `Invalid SamRock link: ${reason}`);
      throw new QrScannerInvalidSamRockLinkException(reason);
    }

    const result: QrScannerPopSamRockResult = {
      type: QrScannerResultType.SAM_ROCK,
      request: link.request,
    };
    logger.log(LOG_TAG, 'Scanner result: SamRock setup link');
    return result;
  }

  private async parseOrThrowInvalid(input: string, asset?: Asset): Promise<ParsedAddress> {
    const result = await addressValidatorService.parseInput(input, asset);
    if (result.ok) {
      return result.parsed;
    }

    logger.warn(LOG_TAG, `Invalid QR parameters: ${result.reason}`);
    if (result.reason === AddressParseFailureReason.AssetNotInManagedAssets) {
      throw new QrScannerUnsupportedAssetIdException();
    }
    if (result.reason === AddressParseFailureReason.NonMatchingAssetId) {
      throw new QrScannerIncompatibleAssetIdException();
    }
    throw new QrScannerInvalidQrParametersException();
  }
}

export const qrScannerService = new QrScannerService();
