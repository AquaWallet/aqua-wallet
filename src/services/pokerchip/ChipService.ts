import { BLOCKSTREAM_INFO_BASE_URL } from '../../config/urls';
import { logger } from '../../utils/logger';
import { Asset, AssetId } from '../wallet/types';
import { detectChipChain, normalizeChipScan, type ChipChain } from './chipAddress';
import {
  ChipBroadcastRejectedError,
  ChipExplorerUnavailableError,
  ChipUnknownAssetError,
  ChipUnreadableAmountError,
  ChipUnsupportedAddressError,
} from './chipErrors';

const LOG_TAG = 'ChipService';

const EXPLORER_TIMEOUT_MS = 15000;
/** A broadcast has to reach a miner, not just an index, so it gets longer than a read. */
const BROADCAST_TIMEOUT_MS = 30000;
/**
 * How Esplora words a refusal that comes from the node itself. A gateway error or a proxy's page
 * comes from something in front of the node and says nothing about the transaction.
 */
const NODE_REFUSAL_PREFIX = 'sendrawtransaction RPC error';
const HEX_DIGITS = /^[0-9a-f]+$/i;
const TXID_HEX = /^[0-9a-f]{64}$/i;
const UNEXPECTED_RESPONSE = 'Explorer returned an unexpected response';

export interface ChipUtxo {
  txid: string;
  vout: number;
  /** Satoshis. */
  value: number;
  confirmed: boolean;
}

export interface ChipBalance {
  address: string;
  chain: ChipChain;
  asset: Asset;
  /** Smallest unit (satoshis for BTC-like). Zero for a drained chip. */
  amount: number;
  /** The outputs behind `amount`, in explorer order. Empty for a drained chip. */
  utxos: ChipUtxo[];
  /**
   * Outputs at the address the sweep leaves behind: another asset, a confidential output, or an
   * entry it cannot spend.
   */
  otherOutputs: number;
  explorerUrl: string;
}

/** One entry of Esplora's `/address/{addr}/utxo` response. */
interface EsploraUtxo {
  txid?: string;
  vout?: number;
  value?: number;
  /** Liquid only, and only for unconfidential outputs. */
  asset?: string;
  status?: { confirmed?: boolean };
}

function toChipUtxos(utxos: EsploraUtxo[]): ChipUtxo[] {
  const spendable: ChipUtxo[] = [];
  for (const u of utxos) {
    if (
      typeof u.txid !== 'string' ||
      !TXID_HEX.test(u.txid) ||
      typeof u.vout !== 'number' ||
      typeof u.value !== 'number'
    ) {
      continue;
    }
    spendable.push({
      txid: u.txid,
      vout: u.vout,
      value: u.value,
      confirmed: u.status?.confirmed === true,
    });
  }
  return spendable;
}

export class ChipService {
  /** Bitcoin lives at the root; Liquid is namespaced under /liquid. */
  private explorerBase(chain: ChipChain): string {
    return chain === 'bitcoin' ? BLOCKSTREAM_INFO_BASE_URL : `${BLOCKSTREAM_INFO_BASE_URL}/liquid`;
  }

  private async fetchWithTimeout(
    url: string,
    timeoutMs: number,
    init?: Omit<RequestInit, 'signal'>,
  ): Promise<Response> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /**
   * One Esplora GET whose OK response `read` turns into a value. Whatever goes wrong on the way,
   * from the network to a body `read` refuses, is the explorer being unavailable.
   */
  private async readExplorer<T>(url: string, read: (response: Response) => Promise<T>): Promise<T> {
    try {
      const response = await this.fetchWithTimeout(url, EXPLORER_TIMEOUT_MS);

      if (!response.ok) {
        throw new ChipExplorerUnavailableError(
          `HTTP ${response.status} ${response.statusText}`.trim(),
        );
      }

      return await read(response);
    } catch (error) {
      if (error instanceof ChipExplorerUnavailableError) throw error;
      const detail = error instanceof Error ? error.message : String(error);
      throw new ChipExplorerUnavailableError(detail);
    }
  }

  private utxoUrl(address: string, chain: ChipChain): string {
    return `${this.explorerBase(chain)}/api/address/${address}/utxo`;
  }

  private explorerUrl(address: string, chain: ChipChain): string {
    return `${this.explorerBase(chain)}/address/${address}`;
  }

  private async fetchUtxos(address: string, chain: ChipChain): Promise<EsploraUtxo[]> {
    return this.readExplorer(this.utxoUrl(address, chain), async response => {
      const body: unknown = await response.json();
      if (!Array.isArray(body)) {
        throw new ChipExplorerUnavailableError(UNEXPECTED_RESPONSE);
      }

      return body as EsploraUtxo[];
    });
  }

  /** Read what a chip holds. A reloaded chip has several UTXOs but is still one balance. */
  async readChip(scanned: string): Promise<ChipBalance> {
    const address = normalizeChipScan(scanned);
    const chain = detectChipChain(address);

    if (!chain) {
      logger.warn(LOG_TAG, 'Scanned code is not a chip address');
      throw new ChipUnsupportedAddressError();
    }

    logger.info(LOG_TAG, `Reading ${chain} chip`);

    const utxos = await this.fetchUtxos(address, chain);
    const explorerUrl = this.explorerUrl(address, chain);

    if (utxos.length === 0) {
      return {
        address,
        chain,
        asset: Asset.fromId(chain === 'bitcoin' ? AssetId.BTC : AssetId.LBTC),
        amount: 0,
        utxos: [],
        otherOutputs: 0,
        explorerUrl,
      };
    }

    // Liquid blinds both value and asset on confidential outputs, so the explorer
    // reports neither. Such a chip cannot be read without its blinding key.
    const readable = utxos.filter(u => typeof u.value === 'number');
    if (readable.length === 0) {
      logger.warn(LOG_TAG, `Chip has ${utxos.length} confidential UTXO(s) with no readable amount`);
      throw new ChipUnreadableAmountError();
    }

    const { asset, liquidAssetId } = this.resolveAsset(chain, readable);
    // A Liquid chip can hold several assets; only the resolved one's balance is shown,
    // so restrict the sum to it rather than adding unlike units together.
    const counted = liquidAssetId ? readable.filter(u => u.asset === liquidAssetId) : readable;
    // Sum the spendable outputs, not the explorer's entries: an entry the sweep would drop
    // must not appear in the balance, or the screen promises more than the sweep can pay.
    const spendable = toChipUtxos(counted);
    const amount = spendable.reduce((sum, u) => sum + u.value, 0);

    if (counted.length < readable.length) {
      logger.warn(LOG_TAG, 'Chip holds more than one asset; showing only the first supported one');
    }
    if (spendable.length < counted.length) {
      logger.warn(LOG_TAG, `Ignoring ${counted.length - spendable.length} malformed UTXO entries`);
    }
    logger.info(LOG_TAG, `Chip holds ${spendable.length} UTXO(s) of ${asset.ticker}`);

    return {
      address,
      chain,
      asset,
      amount,
      utxos: spendable,
      otherOutputs: utxos.length - spendable.length,
      explorerUrl,
    };
  }

  /** Rejects with ChipExplorerUnavailableError when the explorer cannot answer. */
  async isChipSwept(chip: ChipBalance): Promise<boolean> {
    const spent = await Promise.all(chip.utxos.map(utxo => this.isOutputSpent(utxo, chip.chain)));
    const unspent = spent.filter(isSpent => !isSpent).length;

    logger.info(LOG_TAG, `${unspent} of ${chip.utxos.length} chip output(s) not reported spent`);
    return unspent === 0;
  }

  /**
   * Esplora also answers `{"spent":false}` for an output of a transaction it does not know, so an
   * output whose funding transaction was replaced or dropped reads as not spent.
   */
  private async isOutputSpent({ txid, vout }: ChipUtxo, chain: ChipChain): Promise<boolean> {
    return this.readExplorer(
      `${this.explorerBase(chain)}/api/tx/${txid}/outspend/${vout}`,
      async response => {
        const body: unknown = await response.json();
        const spent = (body as { spent?: unknown } | null)?.spent;
        if (typeof spent !== 'boolean') {
          throw new ChipExplorerUnavailableError(UNEXPECTED_RESPONSE);
        }

        return spent;
      },
    );
  }

  /** A transaction's raw hex, lowercased; every failure is a ChipExplorerUnavailableError. */
  async fetchTxHex(txid: string, chain: ChipChain): Promise<string> {
    return this.readExplorer(`${this.explorerBase(chain)}/api/tx/${txid}/hex`, async response => {
      const hex = (await response.text()).trim();
      if (hex.length % 2 !== 0 || !HEX_DIGITS.test(hex)) {
        throw new ChipExplorerUnavailableError(UNEXPECTED_RESPONSE);
      }

      return hex.toLowerCase();
    });
  }

  /**
   * Publish a signed transaction. Esplora speaks text/plain both ways: a txid on success, and
   * on a 400 the node's own reason for refusing it. Any other failure leaves the transaction's
   * fate unknown, so it is reported as the explorer being unavailable, never as a refusal.
   */
  async broadcast(rawHex: string, chain: ChipChain): Promise<string> {
    try {
      const response = await this.fetchWithTimeout(
        `${this.explorerBase(chain)}/api/tx`,
        BROADCAST_TIMEOUT_MS,
        { method: 'POST', body: rawHex },
      );
      const body = (await response.text()).trim();

      if (response.ok) {
        logger.info(LOG_TAG, 'Sweep broadcast accepted');
        return body;
      }

      if (response.status === 400 && body.startsWith(NODE_REFUSAL_PREFIX)) {
        logger.warn(LOG_TAG, 'Node refused the sweep');
        throw new ChipBroadcastRejectedError(body);
      }

      logger.warn(
        LOG_TAG,
        `Broadcast failed with HTTP ${response.status} and no word from the node`,
      );
      throw new ChipExplorerUnavailableError(
        `HTTP ${response.status} ${response.statusText}`.trim(),
      );
    } catch (error) {
      if (error instanceof ChipBroadcastRejectedError) throw error;
      if (error instanceof ChipExplorerUnavailableError) throw error;
      if (error instanceof Error && error.name === 'AbortError') {
        throw new ChipExplorerUnavailableError(
          `Broadcast timed out after ${BROADCAST_TIMEOUT_MS}ms`,
        );
      }
      throw new ChipExplorerUnavailableError(
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  /**
   * Picks the first UTXO whose asset the app supports, so a chip carrying an
   * unrecognised token alongside L-BTC still reports the L-BTC.
   */
  private resolveAsset(
    chain: ChipChain,
    utxos: EsploraUtxo[],
  ): { asset: Asset; liquidAssetId?: string } {
    if (chain === 'bitcoin') return { asset: Asset.fromId(AssetId.BTC) };

    let firstAssetId: string | undefined;
    for (const utxo of utxos) {
      if (!utxo.asset) continue;
      firstAssetId ??= utxo.asset;
      const asset = Asset.fromLiquidId(utxo.asset);
      if (!asset.isUnknown()) return { asset, liquidAssetId: utxo.asset };
    }

    if (!firstAssetId) throw new ChipUnreadableAmountError();

    logger.warn(LOG_TAG, 'Chip holds only Liquid assets outside the registry');
    throw new ChipUnknownAssetError(firstAssetId);
  }
}

export const chipService = new ChipService();
