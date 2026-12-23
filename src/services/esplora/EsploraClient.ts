import * as liquid from 'liquidjs-lib';
import {
  BLOCKSTREAM_INFO_BASE_URL,
  MEMPOOL_SPACE_BITCOIN_URL,
  MEMPOOL_SPACE_LIQUID_URL,
} from '../../config/urls';
import { logger } from '../../utils/logger';
import { errorMessage } from '../errors/errorMessage';
import { EsploraBroadcastRejectedError, EsploraUnavailableError } from './esploraErrors';

export type EsploraChain = 'bitcoin' | 'liquid' | 'liquidtestnet';

export interface EsploraTx {
  txid: string;
  vin: { witness?: string[]; prevout?: { scriptpubkey?: string } | null }[];
  vout: { scriptpubkey?: string }[];
  status?: { confirmed?: boolean };
}

/** Liquid omits `value` and `asset` on confidential outputs. */
export interface EsploraUtxo {
  txid?: string;
  vout?: number;
  value?: number;
  asset?: string;
  status?: { confirmed?: boolean };
}

const LOG_TAG = 'EsploraClient';

/**
 * Tried in order. Both providers answer the same Esplora API and start a node's refusal with the
 * same prefix, so a second host cannot turn a refusal into an outage or the other way round.
 */
const API_BASES: Record<EsploraChain, readonly string[]> = {
  bitcoin: [`${BLOCKSTREAM_INFO_BASE_URL}/api`, `${MEMPOOL_SPACE_BITCOIN_URL}/api`],
  liquid: [`${BLOCKSTREAM_INFO_BASE_URL}/liquid/api`, `${MEMPOOL_SPACE_LIQUID_URL}/api`],
  liquidtestnet: [
    `${BLOCKSTREAM_INFO_BASE_URL}/liquidtestnet/api`,
    `${MEMPOOL_SPACE_LIQUID_URL}/liquidtestnet/api`,
  ],
};

/**
 * How Esplora words a refusal that comes from the node itself. A gateway error or a proxy's page
 * comes from something in front of the node and says nothing about the transaction.
 */
const NODE_REFUSAL_PREFIX = 'sendrawtransaction RPC error';
const HEX_DIGITS = /^[0-9a-f]+$/i;
const UNEXPECTED_RESPONSE = 'Explorer returned an unexpected response';

interface RequestOptions {
  /** Per host, so an outage on the first can double the wait. */
  timeoutMs: number;
  method?: 'GET' | 'POST';
  body?: string;
  /** Off where a stale or empty answer from the second host is the unsafe one. */
  fallback?: boolean;
}

export interface ScriptHashTxsOptions {
  timeoutMs: number;
  fallback: boolean;
}

class EsploraClient {
  /** Every transaction touching the script, mempool included. */
  async scriptHashTxs(
    chain: EsploraChain,
    outputScriptHex: string,
    { timeoutMs, fallback }: ScriptHashTxsOptions,
  ): Promise<EsploraTx[]> {
    // Esplora keys scripts by the plain SHA-256, not Electrum's byte-reversed form.
    const scriptHash = liquid.crypto.sha256(Buffer.from(outputScriptHex, 'hex')).toString('hex');
    return this.request(
      chain,
      `/scripthash/${scriptHash}/txs`,
      { timeoutMs, fallback },
      readArray<EsploraTx>,
    );
  }

  async addressUtxos(
    chain: EsploraChain,
    address: string,
    timeoutMs: number,
  ): Promise<EsploraUtxo[]> {
    return this.request(chain, `/address/${address}/utxo`, { timeoutMs }, readArray<EsploraUtxo>);
  }

  /**
   * Esplora also answers `{"spent":false}` for an output of a transaction it does not know, so an
   * output whose funding transaction was replaced or dropped reads as not spent.
   */
  async isOutputSpent(
    chain: EsploraChain,
    txid: string,
    vout: number,
    timeoutMs: number,
  ): Promise<boolean> {
    return this.request(chain, `/tx/${txid}/outspend/${vout}`, { timeoutMs }, async response => {
      const body: unknown = await response.json();
      const spent = (body as { spent?: unknown } | null)?.spent;
      if (typeof spent !== 'boolean') throw new EsploraUnavailableError(UNEXPECTED_RESPONSE);
      return spent;
    });
  }

  async txHex(chain: EsploraChain, txid: string, timeoutMs: number): Promise<string> {
    return this.request(chain, `/tx/${txid}/hex`, { timeoutMs }, async response => {
      const hex = (await response.text()).trim();
      if (hex.length % 2 !== 0 || !HEX_DIGITS.test(hex)) {
        throw new EsploraUnavailableError(UNEXPECTED_RESPONSE);
      }
      return hex.toLowerCase();
    });
  }

  /**
   * Bitcoin fee rates in Sat/vB, keyed by confirmation target in blocks. Blockstream only: the fee
   * service calls this after mempool.space has failed, so falling back would ask it again.
   */
  async feeEstimates(timeoutMs: number): Promise<Record<string, unknown>> {
    const options = { timeoutMs, fallback: false };
    return this.request('bitcoin', '/fee-estimates', options, async response => {
      const body: unknown = await response.json();
      if (typeof body !== 'object' || body === null || Array.isArray(body)) {
        throw new EsploraUnavailableError(UNEXPECTED_RESPONSE);
      }
      return body as Record<string, unknown>;
    });
  }

  /**
   * Publish a signed transaction and return its txid. Esplora speaks text/plain both ways: the
   * txid on success, and on a 400 the node's own reason for refusing it. Any other failure leaves
   * the transaction's fate unknown, so it is an EsploraUnavailableError, never a refusal.
   */
  async broadcast(chain: EsploraChain, rawHex: string, timeoutMs: number): Promise<string> {
    return this.request(
      chain,
      '/tx',
      { timeoutMs, method: 'POST', body: rawHex },
      async response => (await response.text()).trim(),
      async response => {
        const body = (await response.text()).trim();
        return response.status === 400 && body.startsWith(NODE_REFUSAL_PREFIX)
          ? new EsploraBroadcastRejectedError(body)
          : undefined;
      },
    );
  }

  /**
   * Asks each host in turn while the last one was unavailable. A node's refusal is a real answer,
   * so it is thrown at once.
   */
  private async request<T>(
    chain: EsploraChain,
    path: string,
    { fallback = true, ...options }: RequestOptions,
    read: (response: Response) => Promise<T>,
    readFailure?: (response: Response) => Promise<Error | undefined>,
  ): Promise<T> {
    const bases = fallback ? API_BASES[chain] : API_BASES[chain].slice(0, 1);
    let lastError: EsploraUnavailableError | undefined;
    for (const [index, base] of bases.entries()) {
      try {
        return await this.requestOnce(`${base}${path}`, options, read, readFailure);
      } catch (error) {
        if (!(error instanceof EsploraUnavailableError)) throw error;
        lastError = error;
        // The base only: the path carries an address or script the exported log must not keep.
        const next = bases[index + 1];
        if (next) logger.warn(LOG_TAG, `${base} unavailable; trying ${next}`);
      }
    }
    throw lastError;
  }

  private async requestOnce<T>(
    url: string,
    { timeoutMs, method = 'GET', body }: Omit<RequestOptions, 'fallback'>,
    read: (response: Response) => Promise<T>,
    readFailure?: (response: Response) => Promise<Error | undefined>,
  ): Promise<T> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { method, body, signal: controller.signal });
      if (!response.ok) {
        const failure = await readFailure?.(response);
        throw (
          failure ??
          new EsploraUnavailableError(`HTTP ${response.status} ${response.statusText ?? ''}`.trim())
        );
      }
      return await read(response);
    } catch (error) {
      if (error instanceof EsploraUnavailableError) throw error;
      if (error instanceof EsploraBroadcastRejectedError) throw error;
      if (error instanceof Error && error.name === 'AbortError') {
        throw new EsploraUnavailableError(`Request timed out after ${timeoutMs}ms`);
      }
      throw new EsploraUnavailableError(errorMessage(error));
    } finally {
      clearTimeout(timeoutId);
    }
  }
}

async function readArray<T>(response: Response): Promise<T[]> {
  const body: unknown = await response.json();
  if (!Array.isArray(body)) throw new EsploraUnavailableError(UNEXPECTED_RESPONSE);
  return body as T[];
}

export const esploraClient = new EsploraClient();
