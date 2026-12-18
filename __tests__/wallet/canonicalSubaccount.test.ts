import { selectCanonicalSubaccount } from '../../src/services/wallet/canonicalSubaccount';

const nested = { pointer: 0, type: 'p2sh-p2wpkh', name: 'nested' };
const native = { pointer: 1, type: 'p2wpkh', name: 'native' };

describe('selectCanonicalSubaccount', () => {
  it('picks Native SegWit on Bitcoin and Nested SegWit on Liquid, whatever the order', () => {
    expect(selectCanonicalSubaccount('bitcoin', [nested, native])).toBe(native);
    expect(selectCanonicalSubaccount('liquid', [native, nested])).toBe(nested);
  });

  it('never falls back to another subaccount', () => {
    expect(selectCanonicalSubaccount('bitcoin', [nested])).toBeUndefined();
    expect(selectCanonicalSubaccount('liquid', [native])).toBeUndefined();
    expect(selectCanonicalSubaccount('bitcoin', [])).toBeUndefined();
  });
});
