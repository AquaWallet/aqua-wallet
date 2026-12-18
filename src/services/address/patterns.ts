/**
 * Address Validation Patterns
 *
 * Regular expressions for cryptocurrency address validation
 */

import {
  isValidTronAddressWithChecksum,
  isValidSolanaAddressWithDecode,
} from './base58AddressValidator';
import { decodeLnurlToUrl } from './lightningUri';

export const ALT_USDT_PATTERNS = {
  /**
   * Basic Eth validation.
   * - Checks for 0x prefix
   * - Checks for 40 hex characters after prefix
   */
  ethereum: /^0x[a-fA-F0-9]{40}$/,

  /**
   * Basic Tron validation.
   * - Checks for T prefix
   * - Checks for 33 characters after prefix
   * - Checks for valid base58 characters
   */
  tron: /^T[1-9A-HJ-NP-Za-km-z]{33}$/,

  /**
   * Basic Binance Smart Chain validation (similar to Ethereum).
   * - Checks for 0x prefix
   * - Checks for 40 hex characters after prefix
   */
  binance: /^0x[a-fA-F0-9]{40}$/,

  /**
   * Basic Solana validation.
   * - Checks for 32-44 characters
   * - Checks for valid base58 characters
   */
  solana: /^[1-9A-HJ-NP-Za-km-z]{32,44}$/,

  /**
   * Basic Polygon validation (similar to Ethereum).
   * - Checks for 0x prefix
   * - Checks for 40 hex characters after prefix
   */
  polygon: /^0x[a-fA-F0-9]{40}$/,

  /**
   * Basic TON validation.
   * - User-friendly format: EQ/UQ prefix followed by 46 base64/base64url chars
   *   Base64 allows A-Z, a-z, 0-9, + and /
   *   Base64url allows A-Z, a-z, 0-9, - and _
   *
   * Bounceable vs Non-bounceable:
   * - EQ prefix (bounceable): Used for smart contracts. If the transaction fails,
   *   funds are automatically returned to the sender minus network fees.
   * - UQ prefix (non-bounceable): Used for simple wallets. If the transaction fails,
   *   funds are NOT returned to protect against replay attacks.
   *
   * - Raw format: workchain_id (0 or -1) followed by : and 64 hex chars
   *   where 0 is basechain and -1 is masterchain
   *
   * See TON docs: https://docs.ton.org/v3/documentation/smart-contracts/addresses
   */
  ton: /^(?:(?:EQ|UQ)[A-Za-z0-9+/_-]{46}|(?:0|-1):[0-9a-fA-F]{64})$/,
} as const;

/**
 * Lightning address format (user@domain.com)
 *
 * Initial check for valid standard lightning address format.
 * Since a lightning address `user@jan3.com` is really just in an email format,
 * this just checks that initial format.
 *
 * The real test of a lightning address is to try to convert it to a
 * well-known lnurlp address and make a request to it.
 */
export const LIGHTNING_ADDRESS_PATTERN = /^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

// ============================================================================
// Alt-USDT Address Validators
// ============================================================================

/**
 * Check if valid Ethereum address
 */
export const isEthAddress = (address: string): boolean => {
  return ALT_USDT_PATTERNS.ethereum.test(address);
};

/**
 * Check if valid Tron address
 */
export const isTronAddress = (address: string): boolean => {
  // Regex pre-check, then Base58Check to catch typos the regex can't.
  return ALT_USDT_PATTERNS.tron.test(address) && isValidTronAddressWithChecksum(address);
};

/**
 * Check if valid Binance Smart Chain address
 */
export const isBepAddress = (address: string): boolean => {
  return ALT_USDT_PATTERNS.binance.test(address);
};

/**
 * Check if valid Solana address
 */
export const isSolAddress = (address: string): boolean => {
  // Regex pre-check, then Base58 decode to confirm 32 bytes.
  return ALT_USDT_PATTERNS.solana.test(address) && isValidSolanaAddressWithDecode(address);
};

/**
 * Check if valid Polygon address
 */
export const isPolAddress = (address: string): boolean => {
  return ALT_USDT_PATTERNS.polygon.test(address);
};

/**
 * Check if valid TON address
 */
export const isTonAddress = (address: string): boolean => {
  return ALT_USDT_PATTERNS.ton.test(address);
};

export const TRON_URI_SCHEME = 'tron:';
export const ETHEREUM_URI_SCHEME = 'ethereum:';

/**
 * Check if input is any alt-USDT address
 */
export const isAltUsdtAddress = (input: string): boolean => {
  return (
    isEthAddress(input) ||
    isTronAddress(input) ||
    isBepAddress(input) ||
    isSolAddress(input) ||
    isPolAddress(input) ||
    isTonAddress(input)
  );
};

// ============================================================================
// Lightning Address Validators
// ============================================================================

/**
 * Check if valid Lightning address format (user@domain.com)
 */
export const isValidLightningAddressFormat = (address: string): boolean => {
  return LIGHTNING_ADDRESS_PATTERN.test(address);
};

// EIP-681 URIs contain @chainId but aren't partial Lightning addresses.
export const isPartialLightningAddress = (input: string): boolean => {
  const lower = input.toLowerCase();
  const isAltUsdtUri = lower.startsWith(TRON_URI_SCHEME) || lower.startsWith(ETHEREUM_URI_SCHEME);
  return input.includes('@') && !isValidLightningAddressFormat(input) && !isAltUsdtUri;
};

export const isValidLNURL = (input: string): boolean => decodeLnurlToUrl(input) !== null;
