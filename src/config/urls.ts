import { AnkaraEnvironment, getAnkaraEnvironment, getCustomRequestHeader } from './ankaraConfig';
import { version as appVersion } from '../../package.json';

// SOCIALS
export const AQUA_TWITTER_URL = 'https://twitter.com/AquaBitcoin';
export const AQUA_INSTAGRAM_URL = 'https://instagram.com/aquabitcoin';
export const AQUA_TELEGRAM_URL = 'https://t.me/aquawallet';

// AQUA WEBSITE
export const AQUA_WEBSITE_URL = 'https://aqua.net';
export const AQUA_SUPPORT_EMAIL = 'support@aqua.net';
export const AQUA_TERMS_OF_SERVICE_URL = 'https://aqua.net/terms';
export const AQUA_PRIVACY_URL = 'https://aqua.net/privacy';
export const AQUA_DOWNLOAD_URL = 'https://aqua.net/download';

// ZENDESK
export const AQUA_ZENDESK_URL =
  'https://jan3.zendesk.com/hc/en-us/requests/new?ticket_form_id=16924244244763';
export const AQUA_ZENDESK_MOON_URL =
  'https://jan3.zendesk.com/hc/en-us/requests/new?ticket_form_id=40190398487067';
export const AQUA_ZENDESK_BOLTZ_URL =
  'https://jan3.zendesk.com/hc/en-us/requests/new?ticket_form_id=47962378070811';
export const AQUA_DIRECT_PEG_IN_URL =
  'https://jan3.zendesk.com/hc/en-us/articles/28007940902043-What-s-Direct-Peg-in-and-how-does-It-work';
export const AQUA_PEG_TIMING_URL = 'https://jan3.zendesk.com/hc/en-us/articles/42481648973851';
export const AQUA_LIGHTNING_RECEIVE_URL =
  'https://jan3.zendesk.com/hc/en-us/articles/21952862266779-How-does-Lightning-work-in-AQUA';
export const AQUA_USDT_RECEIVE_URL =
  'https://jan3.zendesk.com/hc/en-us/articles/45973732309915-What-is-Tether-USD-USDt-and-how-does-It-work-in-AQUA';
export const AQUA_ASSET_FEE_TX_INFO_URL =
  'https://jan3.zendesk.com/hc/en-us/articles/46013181316379-Why-do-I-see-USDt-Fee-or-other-asset-fees-in-my-L-BTC-history';
export const AQUA_ZENDESK_FAQ_URL = 'http://jan3.zendesk.com/';

// Zendesk form field IDs
export const ZENDESK_FORM_FIELD_CARD_FIELD_ID = '40744642792347';
export const ZENDESK_FORM_FIELD_AQUA_VERSION = '35450967121051';
export const ZENDESK_FORM_FIELD_BOLTZ_SWAP_ID = '47962289026459';
/** Support routes Boltz tickets on this exact subject — never translate or reword it. */
const ZENDESK_BOLTZ_SWAP_SUPPORT_SUBJECT = 'Boltz Swap Support';

// BLOCKSTREAM.INFO
export const BLOCKSTREAM_INFO_BASE_URL = 'https://blockstream.info';
export const BLOCKSTREAM_ELECTRUM_BASE_URL = 'blockstream.info';

// SIDESWAP
export const SIDESWAP_WEBSITE = 'https://sideswap.io';
export const SIDESWAP_SUPPORT_URL = 'https://sideswap.io/support/';
export const SIDESWAP_MAINNET_URL = 'https://api.sideswap.io/';
export const SIDESWAP_TESTNET_URL = 'https://api-testnet.sideswap.io/';

// SIDESHIFT
export const SIDESHIFT_WEBSITE = 'https://sideshift.ai';
export const SIDESHIFT_ORDERS_URL = 'https://sideshift.ai/orders';
export const SIDESHIFT_URL = 'https://sideshift.ai/api/v2/';

// CHANGELLY
export const CHANGELLY_SUPPORT_URL = 'https://support.changelly.com/';
export const CHANGELLY_TRACK_URL = 'https://changelly.com/track';

// MEMPOOL.SPACE
export const MEMPOOL_SPACE_BITCOIN_URL = 'https://mempool.space';
export const MEMPOOL_SPACE_API_URL = `${MEMPOOL_SPACE_BITCOIN_URL}/api/v1`;

export const MEMPOOL_SPACE_LIQUID_URL = 'https://liquid.network';

// Aqua Ankara API
export const AQUA_ANKARA_STAGING_API_URL = 'https://test.aquabtc.com';
export const AQUA_ANKARA_PROD_API_URL = 'https://ankara.aquabtc.com';

// The Android emulator's alias for the host machine's localhost.
export const DEFAULT_AQUA_ANKARA_LOCAL_API_URL = 'http://10.0.2.2:8000';

/** `.env` may point LOCAL at a tunnel instead; inlined at build time via babel-plugin-inline-dotenv (see babel.config.js). */
export function getAnkaraLocalApiUrl(): string {
  const configured = process.env.AQUA_ANKARA_LOCAL_API_URL?.trim();
  if (!configured) {
    return DEFAULT_AQUA_ANKARA_LOCAL_API_URL;
  }
  return configured.replace(/\/$/, '');
}

export function getAnkaraBaseUrl(): string {
  switch (getAnkaraEnvironment()) {
    case AnkaraEnvironment.STAGING:
      return AQUA_ANKARA_STAGING_API_URL;
    case AnkaraEnvironment.LOCAL:
      return getAnkaraLocalApiUrl();
    default:
      return AQUA_ANKARA_PROD_API_URL;
  }
}

/** Carries the Experimental Features secret. */
export const CUSTOM_REQUEST_HEADER_NAME = 'X-Aqua-Debug';

/**
 * Headers every request to a JAN3 backend carries. An ngrok dev tunnel answers
 * with an interstitial page unless its skip header is present.
 */
export function getAnkaraRequestHeaders(
  extra: Record<string, string> = {},
): Record<string, string> {
  const headers = { ...extra };
  if (getAnkaraEnvironment() === AnkaraEnvironment.LOCAL) {
    headers['ngrok-skip-browser-warning'] = 'true';
  }
  const customRequestHeader = getCustomRequestHeader();
  if (customRequestHeader !== null) {
    headers[CUSTOM_REQUEST_HEADER_NAME] = customRequestHeader;
  }
  return headers;
}

export function getChangellyApiUrl(): string {
  return `${getAnkaraBaseUrl()}/api/v1/changelly`;
}

// Legacy export — prefer getChangellyApiUrl() so the URL follows the active Ankara environment.
export const CHANGELLY_URL = `${AQUA_ANKARA_PROD_API_URL}/api/v1/changelly`;

// Moon (Dolphin Card)
export const MOON_TERMS_OF_SERVICE_URL = 'https://aqua.net/dolphin-card-terms-and-conditions/';
export const MOON_CARD_AGREEMENT_URL = 'https://aqua.net/dolphin-cardholder-agreement/';
export const TOP_UP_WARNING_URL =
  'https://jan3.zendesk.com/hc/en-us/articles/36109018383515-Can-I-withdraw-funds-from-my-Dolphin-Card';

// Jan3
export const JAN3_WEBSITE_URL = 'https://jan3.com/';
export const JAN3_TERMS_OF_SERVICE_URL = 'https://jan3.com/terms-of-service/';
export const JAN3_PRIVACY_POLICY_URL = 'https://jan3.com/privacy-policy/';
export const JAN3_AQUA_TO_AQUA_TRANSACTIONS_INFO_URL =
  'https://jan3.zendesk.com/hc/en-us/articles/41733850650779-Understanding-AQUA-to-AQUA-Lightning-Transactions';

// BLOCKSTREAM PRICING (exchange rates)
export const BLOCKSTREAM_PRICING_API_URL =
  'https://green-bitcoin-mainnet.blockstream.com/prices/v0';

// LIGHTNING PROOF OF PAYMENT
export const PROOF_OF_PAYMENT_BASE_URL = 'https://validate-payment.com/';

// Marketplace Services
export const CHAPSMART_URL = 'https://chapsmart.com/';

export function buildUrlWithParams(baseUrl: string, queryParams?: Record<string, string>): string {
  if (!queryParams || Object.keys(queryParams).length === 0) {
    return baseUrl;
  }

  const url = new URL(baseUrl);

  Object.entries(queryParams).forEach(([key, value]) => {
    if (value) {
      url.searchParams.set(key, value);
    }
  });

  return url.toString();
}

export function getServiceSupportUrl(serviceType: string, orderId: string): string | null {
  switch (serviceType) {
    case 'sideswap':
      return SIDESWAP_SUPPORT_URL;
    case 'boltz':
      return getAquaBoltzZendeskUrl(orderId);
    case 'sideshift':
      return `${SIDESHIFT_ORDERS_URL}/${orderId}`;
    case 'changelly':
      return CHANGELLY_SUPPORT_URL;
    default:
      return null;
  }
}

export function getAquaZendeskUrl(aquaVersion: string): string {
  return buildUrlWithParams(AQUA_ZENDESK_URL, {
    [`tf_${ZENDESK_FORM_FIELD_AQUA_VERSION}`]: aquaVersion,
  });
}

export function getAquaMoonZendeskUrl(
  subject: string,
  cardId: string,
  aquaVersion: string,
): string {
  return buildUrlWithParams(AQUA_ZENDESK_MOON_URL, {
    [`tf_${ZENDESK_FORM_FIELD_CARD_FIELD_ID}`]: cardId,
    [`tf_${ZENDESK_FORM_FIELD_AQUA_VERSION}`]: aquaVersion,
    tf_subject: subject,
  });
}

/**
 * Reads the app version itself rather than taking it as a parameter, so `getServiceSupportUrl`
 * can route Boltz here without threading a version through every caller.
 */
export function getAquaBoltzZendeskUrl(swapId: string): string {
  return buildUrlWithParams(AQUA_ZENDESK_BOLTZ_URL, {
    [`tf_${ZENDESK_FORM_FIELD_BOLTZ_SWAP_ID}`]: swapId,
    [`tf_${ZENDESK_FORM_FIELD_AQUA_VERSION}`]: appVersion,
    tf_subject: ZENDESK_BOLTZ_SWAP_SUPPORT_SUBJECT,
  });
}
