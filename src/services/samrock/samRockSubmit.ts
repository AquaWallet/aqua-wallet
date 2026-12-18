import { logger } from '../../utils/logger';
import { SAMROCK_DETAIL_MAX_CHARS, SamRockError, type SamRockErrorReason } from './samRockErrors';
import { truncateChars } from '../errors/truncateChars';
import type { SamRockHttpRequest, SamRockRail, SamRockRequest } from './samRockLink';
import type { SamRockPayload } from './samRockPayload';

const LOG_TAG = 'SamRockSubmit';

// Aborting does not stop the server, so a long wait turns ambiguous outcomes into definite ones.
export const SAMROCK_SUBMIT_TIMEOUT_MS = 60000;

export type SamRockOutcome =
  | { kind: 'success'; rails: SamRockRail[] }
  | { kind: 'partial'; succeeded: SamRockRail[]; failedDetail: string };

type JsonObject = Record<string, unknown>;

// A Map, not an object literal: a server key such as "constructor" must not resolve
// through Object.prototype.
const RAIL_BY_RESULT_KEY: ReadonlyMap<string, SamRockRail> = new Map<string, SamRockRail>([
  ['btc', 'btc'],
  ['lbtc', 'lbtc'],
  ['btcln', 'btcln'],
]);

const INVISIBLE_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x061c, 0x061c],
  [0x200b, 0x200f],
  [0x202a, 0x202e],
  [0x2060, 0x2069],
  [0xfeff, 0xfeff],
];

function asObject(value: unknown): JsonObject | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonObject)
    : undefined;
}

function parseJsonObject(text: string): JsonObject | undefined {
  try {
    return asObject(JSON.parse(text));
  } catch {
    return undefined;
  }
}

// The plugin serialises camelCase while its README documents PascalCase.
function lookup(object: JsonObject | undefined, lowerCaseKey: string): unknown {
  if (!object) {
    return undefined;
  }
  const match = Object.keys(object).find(candidate => candidate.toLowerCase() === lowerCaseKey);
  return match === undefined ? undefined : object[match];
}

function firstText(...values: unknown[]): string | undefined {
  return values.find(
    (value): value is string => typeof value === 'string' && value.trim().length > 0,
  );
}

// Server text is shown to the user: control characters become spaces, bidi overrides and
// zero-width characters are dropped. A char-code loop behaves the same in Jest and Hermes.
function cleanServerText(text: string): string {
  const bounded = truncateChars(text, SAMROCK_DETAIL_MAX_CHARS);
  let cleaned = '';
  for (let index = 0; index < bounded.length; index += 1) {
    const code = bounded.charCodeAt(index);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      cleaned += ' ';
    } else if (!INVISIBLE_RANGES.some(([from, to]) => code >= from && code <= to)) {
      cleaned += bounded[index];
    }
  }
  return cleaned.replace(/ {2,}/g, ' ').trim();
}

function reasonForStatus(status: number): SamRockErrorReason {
  if (status === 404) {
    return 'otpExpired';
  }
  if (status === 429) {
    return 'rateLimited';
  }
  return status >= 500 ? 'ambiguous' : 'serverRejected';
}

export function parseSamRockResponse(
  status: number,
  bodyText: string,
  requestedRails: readonly SamRockRail[],
  host: string,
): SamRockOutcome {
  if (status !== 200) {
    throw new SamRockError(reasonForStatus(status), `HTTP ${status}`);
  }

  const envelope = parseJsonObject(bodyText);
  const results = asObject(lookup(asObject(lookup(envelope, 'result')), 'results'));
  // AQUA Pay answers {"ok":true} for the whole setup, without per-rail results.
  if (!results && lookup(envelope, 'ok') === true) {
    return { kind: 'success', rails: [...requestedRails] };
  }
  if (!envelope || !results) {
    throw new SamRockError('ambiguous', 'unreadable response');
  }

  // Plugins up to 1.0.4 hard-code the envelope to success:true, so only the per-rail
  // entries can prove a setup. They are iterated, never looked up by rail name.
  // A success under a key that names no rail proves nothing and is ignored.
  const succeeded: SamRockRail[] = [];
  const failedLines: string[] = [];
  for (const [resultKey, value] of Object.entries(results)) {
    const entry = asObject(value);
    if (lookup(entry, 'success') === true) {
      const rail = RAIL_BY_RESULT_KEY.get(resultKey.toLowerCase().replace(/[^a-z]/g, ''));
      if (rail && !succeeded.includes(rail)) {
        succeeded.push(rail);
      }
    } else {
      const text = firstText(lookup(entry, 'error'), lookup(entry, 'message'));
      failedLines.push(text ? `${resultKey}: ${text}` : resultKey);
    }
  }

  const envelopeFailed = lookup(envelope, 'success') === false;
  if (failedLines.length === 0 && envelopeFailed) {
    failedLines.push(firstText(lookup(envelope, 'message')) ?? '');
  }
  const failedDetail = truncateChars(
    failedLines
      .map(cleanServerText)
      .filter(line => line.length > 0)
      .join('\n'),
    SAMROCK_DETAIL_MAX_CHARS,
  );

  if (succeeded.length === 0) {
    throw failedDetail
      ? new SamRockError('setupRejected', failedDetail, host)
      : new SamRockError('setupRejected');
  }
  // A rail the server leaves out of `results` proves nothing, so it counts as not set up:
  // without this, a plugin that silently drops an unsupported rail would read as a full success.
  const everyRequestedRailSucceeded = requestedRails.every(rail => succeeded.includes(rail));
  if (failedLines.length === 0 && everyRequestedRailSucceeded) {
    return { kind: 'success', rails: [...requestedRails] };
  }
  return { kind: 'partial', succeeded, failedDetail };
}

// Hand-written on purpose: RN's URL class misreports hosts, and this URL carries the OTP.
function originOf(url: string): string | undefined {
  const match = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)/i.exec(url);
  if (!match) {
    return undefined;
  }
  const scheme = match[1].toLowerCase();
  const authority = match[2].toLowerCase();
  const hostPort = authority.slice(authority.lastIndexOf('@') + 1);
  return `${scheme}://${scheme === 'https' ? hostPort.replace(/:443$/, '') : hostPort}`;
}

async function postForm(
  request: SamRockHttpRequest,
  payload: SamRockPayload,
): Promise<{ status: number; finalUrl: string; bodyText: string }> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), SAMROCK_SUBMIT_TIMEOUT_MS);
  // Multipart: AQUA Pay cannot read a url-encoded body, while the BTCPay plugin reads both.
  // No Content-Type header, so fetch adds the multipart boundary.
  const form = new FormData();
  form.append('json', JSON.stringify(payload));
  try {
    const response = await fetch(request.uploadUrl, {
      method: 'POST',
      body: form,
      credentials: 'omit',
      signal: controller.signal,
    });
    // The server answers 200 for success and failure alike, so the body is read first.
    const bodyText = await response.text();
    return { status: response.status, finalUrl: response.url, bodyText };
  } catch (error) {
    const timedOut = error instanceof Error && error.name === 'AbortError';
    logger.warn(LOG_TAG, timedOut ? 'No answer before the timeout' : 'No response received');
    throw new SamRockError('ambiguous', timedOut ? 'timeout' : 'no response');
  } finally {
    clearTimeout(timeoutId);
  }
}

async function submitOverHttp(
  request: SamRockHttpRequest,
  payload: SamRockPayload,
): Promise<SamRockOutcome> {
  const { status, finalUrl, bodyText } = await postForm(request, payload);
  logger.info(LOG_TAG, `HTTP ${status}, body length ${bodyText.length}`);

  // RN fetch cannot disable redirects. This check protects the verdict, not the disclosure.
  // An empty response.url means the platform did not report where the answer came from, so the
  // check cannot run; the answer is still parsed, because failing every setup on a platform that
  // never reports the url is worse than not noticing a redirect. Measured non-empty on Android
  // (RN 0.82, emulator, 2026-09-23); unverified on iOS, hence the warning.
  if (!finalUrl) {
    logger.warn(LOG_TAG, 'Response carried no url: origin not checked');
  } else if (originOf(finalUrl) !== `https://${request.host}`) {
    logger.warn(LOG_TAG, 'Response came from another origin');
    throw new SamRockError('ambiguous', 'redirected');
  }
  return parseSamRockResponse(status, bodyText, request.rails, request.host);
}

export async function submitSamRock(
  request: SamRockRequest,
  payload: SamRockPayload,
): Promise<SamRockOutcome> {
  switch (request.transport) {
    case 'http':
      return submitOverHttp(request, payload);
    default: {
      const unsupported: never = request.transport;
      throw new Error(`Unsupported SamRock transport: ${String(unsupported)}`);
    }
  }
}
