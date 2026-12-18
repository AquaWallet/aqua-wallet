let mockKnownOffline = false;
jest.mock('../../src/services/connectivity/ConnectivityService', () => ({
  connectivityService: { isKnownOffline: () => mockKnownOffline },
}));

import { LnurlException, LnurlFailure } from '../../src/services/lightning/lnurlErrors';

const ctx = { t: ((key: string) => key) as never, formatCrypto: () => '' };

test.each<[string, LnurlFailure, boolean, string]>([
  [
    'an unreachable service while online',
    LnurlFailure.Unreachable,
    false,
    'lnurlServiceUnreachable',
  ],
  [
    'an unreachable service while offline',
    LnurlFailure.Unreachable,
    true,
    'errorNoInternetConnection',
  ],
  ['a timeout while offline', LnurlFailure.Timeout, true, 'errorNoInternetConnection'],
  ['an invoice mismatch while offline', LnurlFailure.InvoiceMismatch, true, 'lnurlInvoiceMismatch'],
  [
    'an address that did not resolve',
    LnurlFailure.AddressNotResolved,
    false,
    'sendAddressResolveLightningFailed',
  ],
])('headlines %s', (_case, failure, offline, headline) => {
  mockKnownOffline = offline;
  expect(new LnurlException(failure, 'detail').toLocalizedMessage(ctx)).toBe(headline);
});
