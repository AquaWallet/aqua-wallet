import * as bitcoin from 'bitcoinjs-lib';
import * as liquid from 'liquidjs-lib';
import { GdkError } from '../gdk/errors';

const ALREADY_BROADCAST =
  /(?:RPC error -27:\s*Transaction already in block chain|\btxn-already-known\b)/i;

export function duplicateBroadcastTxId(
  error: unknown,
  rawHex: string | undefined,
  isLiquid: boolean,
): string | null {
  if (!(error instanceof GdkError) || !ALREADY_BROADCAST.test(error.code) || !rawHex) {
    return null;
  }

  try {
    return isLiquid
      ? liquid.Transaction.fromHex(rawHex).getId()
      : bitcoin.Transaction.fromHex(rawHex).getId();
  } catch {
    return null;
  }
}
