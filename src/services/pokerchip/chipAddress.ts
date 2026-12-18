import { addressValidatorService } from '../address/AddressValidatorService';
import { stripAddressUri } from '../address/bip21';
import type { TransactionNetwork } from '../transactions/types';

/** Aliased rather than redeclared: a chip's chain is recorded as a transaction's network. */
export type ChipChain = TransactionNetwork;

export function normalizeChipScan(scanned: string): string {
  return stripAddressUri(scanned);
}

export function detectChipChain(address: string): ChipChain | undefined {
  return addressValidatorService.detectChain(address);
}

export function isChipAddress(scanned: string): boolean {
  return detectChipChain(normalizeChipScan(scanned)) !== undefined;
}
