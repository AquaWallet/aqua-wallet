const NOVIUZ_KYC_HOST = 'kyc.noviuz.com';
// Ankara's local mock (`EULEN_LOCAL_MOCK`) returns this host instead of Noviuz.
const LOCAL_MOCK_KYC_HOST = 'example.com';

// Same shape as `urlOriginForLog`: the phone's `URL` class does not match Jest's.
const HTTPS_AUTHORITY = /^https:\/\/(?:([^/?#]*)@)?([^/?#]*)/i;

/** HTTPS verification page on the Noviuz host. The local mock host is accepted only in dev. */
export function isNoviuzVerificationUrl(value: string): boolean {
  const match = HTTPS_AUTHORITY.exec(value);
  if (!match || match[1] !== undefined) return false;
  const hostPort = match[2];
  if (!hostPort) return false;
  const host = hostPort.replace(/:\d+$/, '').toLowerCase();
  if (host === NOVIUZ_KYC_HOST) return true;
  return __DEV__ && host === LOCAL_MOCK_KYC_HOST;
}
