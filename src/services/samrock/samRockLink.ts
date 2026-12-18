// LEAF MODULE: imports nothing, so AddressValidatorService can import it without a barrel cycle.
// Never parse a SamRock link with `new URL()` or `URLSearchParams`: React Native ships its own
// implementations (the URL one reports the wrong host when an '@' appears later in the link, the
// URLSearchParams one throws on a malformed '%'), and Jest runs Node's, so tests cannot see it.

export type SamRockRail = 'btc' | 'lbtc' | 'btcln';

export const ALL_SAMROCK_RAILS: readonly SamRockRail[] = ['btc', 'lbtc', 'btcln'];

export interface SamRockHttpRequest {
  transport: 'http';
  /** Canonical host[:port]: shown to the user, connected to, persisted. */
  host: string;
  rails: SamRockRail[];
  /** Rebuilt from parsed parts, carries only ?otp=. Never logged or persisted. */
  uploadUrl: string;
}

export type SamRockRequest = SamRockHttpRequest;

export type SamRockLinkInvalidReason =
  | 'tooLong'
  | 'insecureScheme'
  | 'unsupportedHost'
  | 'malformed'
  | 'missingOtp'
  | 'unknownRails';

export type SamRockLinkParseResult =
  | { kind: 'notSamRock' }
  | { kind: 'ok'; request: SamRockRequest }
  | { kind: 'invalid'; reason: SamRockLinkInvalidReason };

const MAX_LINK_LENGTH = 2048;
const MAX_HOST_LENGTH = 253;
const MAX_STORE_ID_LENGTH = 64;
const MAX_PORT = 65535;
const DEFAULT_HTTPS_PORT = 443;
const PATH_MARKER = '/samrock/protocol';
const PLUGIN_PATH_SEGMENT_COUNT = 4;

const HOST_LABEL = /^[A-Za-z0-9-]+$/;
const DIGIT_LABEL = /^[0-9]+$/;
const PORT = /^[0-9]{1,5}$/;
const PATH_SEGMENT = /^[A-Za-z0-9._~-]+$/;
const OTP = /^[A-Za-z0-9_-]{8,128}$/;

const ALL_RAILS_TOKEN = 'all';

// A Map, not an object literal: a token such as "constructor" must not resolve through the prototype.
const RAIL_ALIASES: ReadonlyMap<string, SamRockRail> = new Map<string, SamRockRail>([
  ['btc-chain', 'btc'],
  ['btc', 'btc'],
  ['liquid-chain', 'lbtc'],
  ['lbtc', 'lbtc'],
  ['btc-ln', 'btcln'],
  ['btcln', 'btcln'],
]);

interface SamRockPath {
  root: string;
  storeId: string;
}

interface SamRockQuery {
  otp?: string;
  setup?: string;
}

/**
 * Tier 1: cheap, scheme-agnostic, case-insensitive, regex-free. Deliberately looser than
 * parseSamRockLink: anything that looks like a setup link must end as `invalid` there, never
 * fall through into address parsing, where the input is logged and sent to a decode endpoint.
 * The otp pair is looked for after the path marker, not after the first '?', so prose such as
 * "Is this it? https://..." in front of a link is still recognised.
 */
export function looksLikeSamRockLink(input: string): boolean {
  if (!input) {
    return false;
  }
  const lower = input.toLowerCase();
  const markerStart = lower.indexOf(PATH_MARKER);
  if (markerStart < 0) {
    return false;
  }
  const afterMarker = markerStart + PATH_MARKER.length;
  return lower.indexOf('?otp=', afterMarker) >= 0 || lower.indexOf('&otp=', afterMarker) >= 0;
}

/** Tier 2. looksLikeSamRockLink(x) === true  =>  the result is `ok` or `invalid`, never `notSamRock`. */
export function parseSamRockLink(input: string): SamRockLinkParseResult {
  if (!looksLikeSamRockLink(input)) {
    return { kind: 'notSamRock' };
  }
  if (input.length > MAX_LINK_LENGTH) {
    return invalid('tooLong');
  }

  const text = input.trim();
  if (/\s/.test(text)) {
    return invalid('malformed');
  }

  const schemeEnd = text.indexOf('://');
  if (schemeEnd <= 0) {
    return invalid('malformed');
  }
  const scheme = text.slice(0, schemeEnd).toLowerCase();
  if (scheme === 'http') {
    return invalid('insecureScheme');
  }
  if (scheme !== 'https') {
    return invalid('malformed');
  }

  const afterScheme = text.slice(schemeEnd + 3);
  const authorityEnd = afterScheme.search(/[/?#]/);
  const authority = authorityEnd < 0 ? afterScheme : afterScheme.slice(0, authorityEnd);
  const host = canonicalHost(authority);
  if (!host) {
    return invalid('unsupportedHost');
  }

  const pathAndQuery = afterScheme.slice(authority.length);
  const queryStart = pathAndQuery.indexOf('?');
  if (queryStart < 0 || pathAndQuery.includes('#')) {
    return invalid('malformed');
  }
  const path = parsePath(pathAndQuery.slice(0, queryStart));
  if (!path) {
    return invalid('malformed');
  }
  const query = parseQuery(pathAndQuery.slice(queryStart + 1));
  if (!query) {
    return invalid('malformed');
  }
  if (query.otp === undefined || !OTP.test(query.otp)) {
    return invalid('missingOtp');
  }
  const rails = resolveRails(query.setup);
  if (!rails) {
    return invalid('unknownRails');
  }

  return {
    kind: 'ok',
    request: {
      transport: 'http',
      host,
      rails,
      uploadUrl: `https://${host}${path.root}/plugins/${path.storeId}/samrock/protocol?otp=${query.otp}`,
    },
  };
}

function invalid(reason: SamRockLinkInvalidReason): SamRockLinkParseResult {
  return { kind: 'invalid', reason };
}

function canonicalHost(authority: string): string | undefined {
  const portStart = authority.indexOf(':');
  const hostPart = portStart < 0 ? authority : authority.slice(0, portStart);
  if (hostPart.length === 0 || hostPart.length > MAX_HOST_LENGTH) {
    return undefined;
  }
  const labels = hostPart.split('.');
  const isLdhLabel = (label: string): boolean =>
    HOST_LABEL.test(label) && !label.startsWith('-') && !label.endsWith('-');
  if (!labels.every(isLdhLabel)) {
    return undefined;
  }
  // WHATWG URL and the OS resolver read a numeric or 0x-prefixed last label as an IPv4 octet (or
  // reject it outright), so the host we'd show would differ from the host actually connected to.
  if (hasNumericLastLabel(labels) && !isCanonicalDottedQuadIPv4(labels)) {
    return undefined;
  }
  const host = hostPart.toLowerCase();
  if (portStart < 0) {
    return host;
  }

  const portText = authority.slice(portStart + 1);
  if (!PORT.test(portText)) {
    return undefined;
  }
  const port = Number(portText);
  if (port < 1 || port > MAX_PORT) {
    return undefined;
  }
  return port === DEFAULT_HTTPS_PORT ? host : `${host}:${port}`;
}

function hasNumericLastLabel(labels: string[]): boolean {
  const last = labels[labels.length - 1].toLowerCase();
  return DIGIT_LABEL.test(last) || last.startsWith('0x');
}

function isCanonicalDottedQuadIPv4(labels: string[]): boolean {
  return labels.length === 4 && labels.every(isCanonicalOctet);
}

function isCanonicalOctet(label: string): boolean {
  if (!DIGIT_LABEL.test(label)) {
    return false;
  }
  if (label.length > 1 && label.startsWith('0')) {
    return false;
  }
  return Number(label) <= 255;
}

function parsePath(path: string): SamRockPath | undefined {
  if (!path.startsWith('/')) {
    return undefined;
  }
  const segments = path.slice(1).split('/');
  if (segments[segments.length - 1] === '') {
    segments.pop();
  }
  if (segments.length < PLUGIN_PATH_SEGMENT_COUNT) {
    return undefined;
  }

  const [plugins, storeId, samrock, protocol] = segments.slice(-PLUGIN_PATH_SEGMENT_COUNT);
  if (
    plugins.toLowerCase() !== 'plugins' ||
    samrock.toLowerCase() !== 'samrock' ||
    protocol.toLowerCase() !== 'protocol' ||
    storeId.length > MAX_STORE_ID_LENGTH ||
    !isSafePathSegment(storeId)
  ) {
    return undefined;
  }

  const rootSegments = segments.slice(0, -PLUGIN_PATH_SEGMENT_COUNT);
  if (!rootSegments.every(isSafePathSegment)) {
    return undefined;
  }
  return { root: rootSegments.map(segment => `/${segment}`).join(''), storeId };
}

// "." and ".." are dot-segments: a server would resolve the rebuilt upload URL to another path.
function isSafePathSegment(segment: string): boolean {
  return PATH_SEGMENT.test(segment) && segment !== '.' && segment !== '..';
}

function parseQuery(query: string): SamRockQuery | undefined {
  const values: SamRockQuery = {};
  for (const pair of query.split('&')) {
    if (pair.length === 0) {
      continue;
    }
    const valueStart = pair.indexOf('=');
    const key = (valueStart < 0 ? pair : pair.slice(0, valueStart)).toLowerCase();
    let value: string;
    try {
      value = decodeURIComponent(valueStart < 0 ? '' : pair.slice(valueStart + 1));
    } catch {
      return undefined;
    }
    if (key !== 'otp' && key !== 'setup') {
      continue;
    }
    if (values[key] !== undefined) {
      return undefined;
    }
    values[key] = value;
  }
  return values;
}

function resolveRails(setup: string | undefined): SamRockRail[] | undefined {
  if (setup === undefined) {
    return [...ALL_SAMROCK_RAILS];
  }
  const named = new Set<SamRockRail>();
  for (const token of setup.toLowerCase().split(',')) {
    if (token === ALL_RAILS_TOKEN) {
      return [...ALL_SAMROCK_RAILS];
    }
    const rail = RAIL_ALIASES.get(token);
    if (rail) {
      named.add(rail);
    }
  }
  if (named.size === 0) {
    return undefined;
  }
  return ALL_SAMROCK_RAILS.filter(rail => named.has(rail));
}
