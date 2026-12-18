/**
 * Secure-storage key prefixes of the Lightning swap secrets. They must stay equal to the names
 * the Flutter app wrote, because the migration matches its entries by them.
 */
export const LN_SWAP_SECRET_KEY_PREFIXES = {
  submarineKeypair: 'boltzNormalPrivateKey_',
  submarinePreimage: 'boltzNormalPreImage_',
  reverseKeypair: 'boltzReversePrivateKey_',
  reversePreimage: 'boltzReversePreImage_',
} as const;

export function isLnSwapSecretKey(key: string): boolean {
  return Object.values(LN_SWAP_SECRET_KEY_PREFIXES).some(
    prefix => key.startsWith(prefix) && key.length > prefix.length,
  );
}
