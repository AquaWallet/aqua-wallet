import { SamRockError } from './samRockErrors';
import type { SamRockRail } from './samRockLink';

export interface SamRockDescriptors {
  btc?: string;
  lbtc?: string;
}

export interface SamRockPayload {
  version: '1.0';
  BTC?: { Descriptor: string };
  LBTC?: { Descriptor: string };
  'BTC-LN'?: { Type: 'boltz'; LBTC: { Descriptor: string } };
}

const KEY_ORIGIN_FINGERPRINT = /\[([0-9a-fA-F]{8})\//;

export function readDescriptorFingerprint(descriptor: string): string | undefined {
  return KEY_ORIGIN_FINGERPRINT.exec(descriptor)?.[1].toLowerCase();
}

/** walletId is the BIP32 master fingerprint, which GDK writes into every key origin. */
export function assertDescriptorsBelongTo(walletId: string, descriptors: SamRockDescriptors): void {
  const expected = walletId.toLowerCase();
  for (const descriptor of [descriptors.btc, descriptors.lbtc]) {
    if (descriptor !== undefined && readDescriptorFingerprint(descriptor) !== expected) {
      throw new SamRockError('missingWalletData', 'descriptor fingerprint mismatch');
    }
  }
}

function requireDescriptor(descriptor: string | undefined, missingDetail: string): string {
  if (!descriptor) {
    throw new SamRockError('missingWalletData', missingDetail);
  }
  return descriptor;
}

export function buildSamRockPayload(
  descriptors: SamRockDescriptors,
  rails: readonly SamRockRail[],
): SamRockPayload {
  const payload: SamRockPayload = { version: '1.0' };
  if (rails.includes('btc')) {
    payload.BTC = {
      Descriptor: requireDescriptor(descriptors.btc, 'bitcoin descriptor unavailable'),
    };
  }
  if (rails.includes('lbtc')) {
    payload.LBTC = {
      Descriptor: requireDescriptor(descriptors.lbtc, 'liquid descriptor unavailable'),
    };
  }
  if (rails.includes('btcln')) {
    payload['BTC-LN'] = {
      Type: 'boltz',
      LBTC: { Descriptor: requireDescriptor(descriptors.lbtc, 'liquid descriptor unavailable') },
    };
  }
  return payload;
}
