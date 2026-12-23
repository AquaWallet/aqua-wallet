import { addressValidatorService } from '../address/AddressValidatorService';
import { LiquidAddressType } from '../address/types';

/** Ankara accepts only these confidential Liquid prefixes. */
const ANKARA_CONFIDENTIAL_PREFIXES = ['lq1', 'VJL', 'VTp'] as const;

export function isAnkaraConfidentialLiquidAddress(address: string): boolean {
  const trimmed = address.trim();
  if (!ANKARA_CONFIDENTIAL_PREFIXES.some(prefix => trimmed.startsWith(prefix))) return false;
  const result = addressValidatorService.validateLiquidAddress(trimmed);
  return result.isValid && result.addressType === LiquidAddressType.BLINDED;
}
