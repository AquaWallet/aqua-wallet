import { isPartialLightningAddress } from '../../src/services/address/patterns';
import { ALT_USDT_PAYMENT_URIS, altUsdtPaymentUri } from '../kit/vectors/addresses';

const ETHEREUM_QR = altUsdtPaymentUri('ethereum').value;

describe('isPartialLightningAddress', () => {
  it.each(['satoshi@', 'satoshi@getalby', 'satoshi@getalby.'])(
    'holds validation for the half-typed lightning address %s',
    input => {
      expect(isPartialLightningAddress(input)).toBe(true);
    },
  );

  it.each([
    'satoshi@getalby.com',
    altUsdtPaymentUri('tron').address,
    ...ALT_USDT_PAYMENT_URIS.map(vector => vector.value),
    ETHEREUM_QR.replace('ethereum:', 'ETHEREUM:').replace(/&uint256=.*$/, ''),
  ])('validates %s right away', input => {
    expect(isPartialLightningAddress(input)).toBe(false);
  });
});
