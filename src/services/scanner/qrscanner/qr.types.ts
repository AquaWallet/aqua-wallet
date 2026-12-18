import { AssetId } from '../../wallet/types';
import { ParsedAddress, LnurlWithdrawParams } from '../../address/types';
import type { SamRockRequest } from '../../samrock/samRockLink';

export enum QrScannerParseAction {
  RETURN_RAW_VALUE = 'returnRawValue',
  ATTEMPT_TO_PARSE = 'attemptToParse',
}

export enum QrScannerResultType {
  SEND = 'send',
  SWAP = 'swap',
  SAM_ROCK = 'samRock',
  LNURL_WITHDRAW = 'lnurlWithdraw',
  REQUIRES_RESTART = 'requiresRestart',
  EMPTY = 'empty',
}

export type ImageScanResult =
  | { kind: 'cancelled' }
  | { kind: 'permission-denied' }
  | { kind: 'picker-error'; message: string }
  | { kind: 'no-qr' }
  | { kind: 'qr'; value: string };

export interface QrScannerArguments {
  /** If provided, validate the scan against this asset */
  assetId?: AssetId;
  /** Default: ATTEMPT_TO_PARSE */
  parseAction?: QrScannerParseAction;
}

export type QrScannerPopResult =
  | QrScannerPopSendResult
  | QrScannerPopSwapResult
  | QrScannerPopSamRockResult
  | QrScannerPopLnurlWithdrawResult
  | QrScannerPopRequiresRestartResult
  | QrScannerPopEmptyResult;

export interface QrScannerPopSendResult {
  type: QrScannerResultType.SEND;
  parsedAddress: ParsedAddress;
}

/** LNURL-withdraw result - a voucher to redeem, the one scan that pays money in rather than out. */
export interface QrScannerPopLnurlWithdrawResult {
  type: QrScannerResultType.LNURL_WITHDRAW;
  withdrawParams: LnurlWithdrawParams;
}

/**
 * Swap result - for SideSwap app links
 */
export interface QrScannerPopSwapResult {
  type: QrScannerResultType.SWAP;
  orderId: string;
  sendAsset: string;
  sendAmount: number;
  recvAsset: string;
  recvAmount: number;
  uploadUrl: string;
}

export interface QrScannerPopSamRockResult {
  type: QrScannerResultType.SAM_ROCK;
  request: SamRockRequest;
}

export interface QrScannerPopRequiresRestartResult {
  type: QrScannerResultType.REQUIRES_RESTART;
}

export interface QrScannerPopEmptyResult {
  type: QrScannerResultType.EMPTY;
}
