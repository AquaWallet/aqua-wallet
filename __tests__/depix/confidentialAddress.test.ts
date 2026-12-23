import { isAnkaraConfidentialLiquidAddress } from '../../src/services/depix/confidentialAddress';
import {
  INVALID_LIQUID_ADDRESSES,
  LIQUID_CONFIDENTIAL_P2WPKH,
  VALID_LIQUID_ADDRESSES,
} from '../kit/vectors/addresses';

describe('Ankara confidential Liquid addresses', () => {
  it('accepts confidential lq1 and VJL addresses and rejects everything else', () => {
    const accepted = VALID_LIQUID_ADDRESSES.filter(vector =>
      isAnkaraConfidentialLiquidAddress(vector.value),
    ).map(vector => vector.label);

    expect(accepted).toEqual([
      'mainnet confidential P2WPKH',
      'mainnet confidential P2WSH',
      'mainnet confidential P2SH-P2WPKH',
    ]);
    expect(isAnkaraConfidentialLiquidAddress(LIQUID_CONFIDENTIAL_P2WPKH.unconfidential)).toBe(
      false,
    );
    for (const vector of INVALID_LIQUID_ADDRESSES) {
      expect(isAnkaraConfidentialLiquidAddress(vector.value)).toBe(false);
    }
    expect(isAnkaraConfidentialLiquidAddress('')).toBe(false);
  });
});
