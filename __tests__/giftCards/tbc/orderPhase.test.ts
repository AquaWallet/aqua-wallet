/** orderPhase — TBC purchase statuses collapsed onto the app's PaymentPhase. */

import { classifyPaymentPhase } from '../../../src/services/giftCards/providers/tbc/orderPhase';
import type { TbcOrder } from '../../../src/services/giftCards/providers/tbc/types';

const emptyClaimData = {
  barcodeChars: '',
  barcodePath: '',
  barcodeType: '',
  claimLink: '',
  claimLinkChallengeAnswer: '',
  codes: [],
};

function orderWith(overrides: Partial<TbcOrder>): TbcOrder {
  return {
    amountFiat: 25,
    amountPaid: null,
    amountSats: 40000,
    archived: false,
    bitcoinPaymentParams: { address: 'bc1qaddr', invoice: 'lnbc1...' },
    btcPrice: null,
    cardType: 'Digital',
    claimData: emptyClaimData,
    currency: 'USD',
    currencySymbol: null,
    date: 0,
    deepLink: null,
    donationSats: 0,
    exchangeFees: null,
    expireTime: 0,
    gifted_on: null,
    gifted_to: null,
    id: 1,
    label: null,
    logo: null,
    name: null,
    notes: null,
    paymentType: 'Lightning',
    product: 'Cryptosteel',
    productId: 'GiftCard_1',
    quantity: 1,
    satsBack: 0,
    satsBackPercentage: 0,
    satsBalancePaid: null,
    sent_to: null,
    status: 'Completed',
    terms: null,
    totalCostFiat: 25,
    usdBalanceGranted: null,
    usdBalancePaid: null,
    userid: 1,
    uuid: 'u',
    warning: null,
    ...overrides,
  };
}

describe('classifyPaymentPhase', () => {
  // Observed in the wild: a freshly-created order's first status read came back
  // with status undefined. Must default to 'unpaid', not skip past the pay screen.
  it('returns "unpaid" when status is undefined, even with claim data present', () => {
    expect(
      classifyPaymentPhase(
        orderWith({
          status: undefined as unknown as TbcOrder['status'],
          claimData: { ...emptyClaimData, claimLink: 'https://x' },
        }),
      ),
    ).toBe('unpaid');
  });
});
