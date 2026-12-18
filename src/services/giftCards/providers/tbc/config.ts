import { isAnkaraDevEnvironment } from '../../../../config/ankaraConfig';

export const TBC_PROD_API_URL = 'https://api.thebitcoincompany.com';
export const TBC_DEV_API_URL = 'https://api.dev.thebitcoincompany.com';

export function getTbcBaseUrl(): string {
  return isAnkaraDevEnvironment() ? TBC_DEV_API_URL : TBC_PROD_API_URL;
}

// JAN3's referral code — anonymous accounts are created under the Referral Model.
export const TBC_REFERRAL_CODE = 'XEOGML';

export const TBC_HTTP_TIMEOUT_MS = 30_000;

// Leave enough headroom for clock skew and in-flight requests.
export const TBC_ACCESS_TOKEN_REFRESH_BUFFER_MS = 600_000;
