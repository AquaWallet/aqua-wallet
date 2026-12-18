import { isAnkaraDevEnvironment } from '../../../../config/ankaraConfig';

const USEBITCOIN_PROD_API_URL = 'https://usebitcoin.jp';
// Staging sells fake cards against real Lightning invoices: paying one spends real funds.
const USEBITCOIN_STAGING_API_URL = 'https://stg-usebitcoin-jp.dev';

// Shipped in the app on purpose: the key only attributes purchases to JAN3 and grants no other access.
const USEBITCOIN_PROD_API_KEY = '5ef53a671ba71f429ff8e6cc852681a534f161619a46bcb3b67ca704f0ec5dc5';
const USEBITCOIN_STAGING_API_KEY =
  'fb3c06bdda75db61fe469e0bb151efe9206b7dd652522b42661738d31e79c291';

export function getUseBitcoinBaseUrl(): string {
  return isAnkaraDevEnvironment() ? USEBITCOIN_STAGING_API_URL : USEBITCOIN_PROD_API_URL;
}

export function getUseBitcoinApiKey(): string {
  return isAnkaraDevEnvironment() ? USEBITCOIN_STAGING_API_KEY : USEBITCOIN_PROD_API_KEY;
}
