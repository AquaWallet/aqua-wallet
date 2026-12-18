let mockKnownOffline = false;
jest.mock('../../src/services/connectivity/ConnectivityService', () => ({
  connectivityService: { isKnownOffline: () => mockKnownOffline },
}));

import { LwkErrorType, wrapLwkError } from '../../src/services/lwk/LwkError';
import { uniffiError } from '../kit/lwkWallet';

const TRANSPORT_ERROR =
  'unexpected HTTP transport error: api.sideswap.io/payjoin: Network Error: Socket is not connected (os error 57)';

const ctx = { t: ((key: string) => key) as never, formatCrypto: () => '' };

test.each<[string, string, boolean, string]>([
  ['a network failure while online', 'payjoin', false, 'somethingWentWrongPeriod'],
  ['a network failure while offline', 'payjoin', true, 'errorNoInternetConnection'],
  ['a local failure while offline', 'finalize', true, 'somethingWentWrongPeriod'],
  ['a chip sweep failure while offline', 'chipSweep', true, 'somethingWentWrongPeriod'],
])("%s: localized headline, LWK's text as the detail", (_, context, offline, headline) => {
  mockKnownOffline = offline;
  const wrapped = wrapLwkError(uniffiError(TRANSPORT_ERROR), context);

  expect(wrapped.toLocalizedMessage(ctx)).toBe(headline);
  expect(wrapped.toLocalizedDetail()).toBe(TRANSPORT_ERROR);
});

test('a failure to open the Electrum connection is typed by its context, whatever LWK says', () => {
  const wrapped = wrapLwkError(
    uniffiError('ClientError(SslHandshakeError(InvalidCertificate(UnknownIssuer)))'),
    'electrum',
  );

  expect(wrapped.type).toBe(LwkErrorType.ELECTRUM_CONNECTION_FAILED);
});
