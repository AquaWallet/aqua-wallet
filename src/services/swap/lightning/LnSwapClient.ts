/**
 * Lightning swap REST client (Boltz v2 API shape).
 *
 * One instance per host. Submarine and reverse can be served by different
 * hosts, so the kind and the host are fixed at construction: the instance you
 * hold answers "which host", and no call can reach another direction.
 */

import { getAnkaraRequestHeaders } from '../../../config/urls';
import { HttpClient } from '../../http/HttpClient';
import { requireLnSwapApiUrl } from './lnSwapHosts';
import type { LnSwapPairInfo, LnSwapPairsResponse, LnSwapStatusResponse } from './LnSwapTypes';
import { LnSwapKind } from './LnSwapTypes';

const LOG_TAG = 'LnSwapClient';

/** Swap calls reach a chain and a Lightning node, so they outlast the default of 10s. */
const HTTP_TIMEOUT_MS = 30_000;

const PAIRS_CACHE_TTL_MS = 60_000;

/** v2 API pair endpoints and the nesting each answers with. */
const PAIR_ENDPOINTS: Record<LnSwapKind, { path: string; from: string; to: string }> = {
  [LnSwapKind.SUBMARINE]: { path: '/swap/submarine', from: 'L-BTC', to: 'BTC' },
  [LnSwapKind.REVERSE]: { path: '/swap/reverse', from: 'BTC', to: 'L-BTC' },
};

export class LnSwapClient extends HttpClient {
  private cachedPairInfo: LnSwapPairInfo | null = null;
  private pairInfoCacheTime = 0;

  constructor(private readonly kind: LnSwapKind, resolveBaseUrl: () => string) {
    // The swap API is a JAN3 backend: it reads the Experimental Features header.
    super(resolveBaseUrl, `${LOG_TAG}:${kind}`, {
      timeoutMs: HTTP_TIMEOUT_MS,
      headers: () => getAnkaraRequestHeaders(),
    });
  }

  async getPairInfo({ fresh = false }: { fresh?: boolean } = {}): Promise<LnSwapPairInfo | null> {
    const now = Date.now();
    // Validity is the timestamp, not the value: a host that answers without
    // offering the pair caches `null`, and testing truthiness would re-request
    // it on every call.
    if (
      !fresh &&
      this.pairInfoCacheTime !== 0 &&
      now - this.pairInfoCacheTime < PAIRS_CACHE_TTL_MS
    ) {
      return this.cachedPairInfo;
    }

    const { path, from, to } = PAIR_ENDPOINTS[this.kind];
    const pairs = await this.request<LnSwapPairsResponse>('GET', path);
    const pairInfo = pairs?.[from]?.[to] ?? null;

    this.cachedPairInfo = pairInfo;
    this.pairInfoCacheTime = now;
    return pairInfo;
  }

  /** v2 API: GET /swap/{id}. */
  async getSwapStatus(swapId: string): Promise<LnSwapStatusResponse> {
    return this.request<LnSwapStatusResponse>('GET', `/swap/${swapId}`);
  }

  /**
   * Signed Liquid BIP21 for a reverse-swap invoice, used to detect Aqua → Aqua
   * direct Liquid payments.
   *
   * v2 API: GET /swap/reverse/{invoice}/bip21. Reverse-only, and not part of
   * the current provider's route set - callers must tolerate a 404.
   *
   * @param invoice - BOLT11 invoice (lowercase, no lightning: prefix)
   */
  async fetchReverseSwapBip21(invoice: string): Promise<{ bip21: string; signature: string }> {
    return this.request<{ bip21: string; signature: string }>(
      'GET',
      `/swap/reverse/${invoice}/bip21`,
      { logPath: '/swap/reverse/<invoice>/bip21' },
    );
  }

  /**
   * Preimage of a settled submarine swap. The provider pays the invoice, so it
   * holds the preimage and it cannot be derived locally.
   *
   * v2 API: GET /swap/submarine/{id}/preimage. Not part of the current
   * provider's route set - callers must tolerate a 404.
   */
  async getSubmarinePreimage(swapId: string): Promise<{ preimage: string }> {
    return this.request<{ preimage: string }>('GET', `/swap/submarine/${swapId}/preimage`);
  }
}

const configuredClients = new Map<LnSwapKind, LnSwapClient>();
const pinnedClients = new Map<string, LnSwapClient>();

/** The client for the host the setup config names for this direction, resolved per request. */
export function getLnSwapClient(kind: LnSwapKind): LnSwapClient {
  const existing = configuredClients.get(kind);
  if (existing) {
    return existing;
  }
  const client = new LnSwapClient(kind, () => requireLnSwapApiUrl(kind));
  configuredClients.set(kind, client);
  return client;
}

/**
 * A client pinned to one host - the one stamped on a swap when it was created,
 * so a swap keeps talking to the provider that holds it after a rotation.
 */
export function getLnSwapClientForHost(kind: LnSwapKind, apiUrl: string): LnSwapClient {
  const key = `${kind}|${apiUrl}`;
  const existing = pinnedClients.get(key);
  if (existing) {
    return existing;
  }
  const client = new LnSwapClient(kind, () => apiUrl);
  pinnedClients.set(key, client);
  return client;
}

/** Drops every client and its pair cache; the next call rebuilds against the current config. */
export function resetLnSwapClient(): void {
  configuredClients.clear();
  pinnedClients.clear();
}
