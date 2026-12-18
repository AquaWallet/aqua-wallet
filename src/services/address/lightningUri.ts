// Hand-parsed rather than `new URL()`: React Native's URL differs from the Node one Jest runs.

import { bech32 } from 'bech32';

const LIGHTNING_SCHEME = /^lightning:(?:\/\/)?/i;

const LUD17_URL = /^(?:lnurlw|lnurlp|lnurlc|keyauth):(?:\/\/)?([^/?#\s][^\s]*)$/i;

const BECH32_LNURL = /^lnurl1[a-z0-9]+$/;

const LUD01_FALLBACK = /^https?:\/\/[^?#]*\?(?:[^#]*&)?lightning=([^&#]+)/i;

const HTTP_URL = /^(https?):\/\/(\S+)$/i;

export const hasLightningScheme = (input: string): boolean => LIGHTNING_SCHEME.test(input);

/** Drops a leading `lightning:` or `lightning://`, any case. */
export const stripLightningScheme = (input: string): string => input.replace(LIGHTNING_SCHEME, '');

const ONION_HOST = /^(?:[a-z0-9-]+\.)+onion\.?$/;

// LUD-01 and LUD-17 allow plain http only for a Tor host. A bare hostname is required: a suffix
// check passes `http://attacker.example\.onion/`, which URL parsers send to attacker.example.
const isOnionHost = (urlRest: string): boolean => {
  const host = urlRest.split(/[/?#]/)[0].replace(/:\d+$/, '').toLowerCase();
  return ONION_HOST.test(host);
};

const decodeLud17 = (input: string): string | null => {
  const match = input.match(LUD17_URL);
  if (!match) return null;
  const rest = match[1];
  return `${isOnionHost(rest) ? 'http' : 'https'}://${rest}`;
};

/** Whether an LNURL endpoint may be fetched: https, or plain http only to a `.onion` host. */
export const isAllowedLnurlUrl = (url: string): boolean => {
  const match = url.match(HTTP_URL);
  if (!match) return false;
  return match[1].toLowerCase() === 'https' || isOnionHost(match[2]);
};

const decodeBech32 = (input: string): string | null => {
  const lower = input.toLowerCase();
  if (!BECH32_LNURL.test(lower)) return null;
  try {
    const { prefix, words } = bech32.decode(lower, lower.length);
    if (prefix !== 'lnurl') return null;
    const url = Buffer.from(bech32.fromWords(words)).toString('utf-8');
    return isAllowedLnurlUrl(url) ? url : null;
  } catch {
    return null;
  }
};

const lud01FallbackValue = (input: string): string | null => {
  const match = input.match(LUD01_FALLBACK);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
};

/**
 * The single rule for what counts as an LNURL: the URL to fetch its params from, or null.
 * Accepts a bech32 LNURL or a LUD-17 URL (`lnurlp://host/path`, also `lnurlp:host/path`),
 * either one optionally wrapped in `lightning:` / `lightning://`, or carried in the
 * `?lightning=` parameter of an http(s) URL (LUD-01 fallback). That carrier is never fetched, so
 * its scheme doesn't matter, and its value may itself be another fallback URL.
 */
export const decodeLnurlToUrl = (input: string): string | null => {
  const fallback = lud01FallbackValue(input);
  if (fallback !== null) return decodeLnurlToUrl(fallback);
  const unwrapped = stripLightningScheme(input);
  return decodeLud17(unwrapped) ?? decodeBech32(unwrapped);
};
