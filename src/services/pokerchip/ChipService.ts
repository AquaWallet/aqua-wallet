import { logger } from '../../utils/logger';
import { esploraClient, type EsploraUtxo } from '../esplora/EsploraClient';
import { Asset, AssetId } from '../wallet/types';
import { detectChipChain, normalizeChipScan, type ChipChain } from './chipAddress';
import {
  ChipUnknownAssetError,
  ChipUnreadableAmountError,
  ChipUnsupportedAddressError,
} from './chipErrors';

const LOG_TAG = 'ChipService';

const EXPLORER_TIMEOUT_MS = 15000;
/** A broadcast has to reach a miner, not just an index, so it gets longer than a read. */
const BROADCAST_TIMEOUT_MS = 30000;
const TXID_HEX = /^[0-9a-f]{64}$/i;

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
  /** Read what a chip holds. A reloaded chip has several UTXOs but is still one balance. */
  async readChip(scanned: string): Promise<ChipBalance> {
    const address = normalizeChipScan(scanned);
    const chain = detectChipChain(address);

    if (!chain) {
      logger.warn(LOG_TAG, 'Scanned code is not a chip address');
      throw new ChipUnsupportedAddressError();
    }

    logger.info(LOG_TAG, `Reading ${chain} chip`);

    const utxos = await esploraClient.addressUtxos(chain, address, EXPLORER_TIMEOUT_MS);

    if (utxos.length === 0) {
      return {
        address,
        chain,
        asset: Asset.fromId(chain === 'bitcoin' ? AssetId.BTC : AssetId.LBTC),
        amount: 0,
        utxos: [],
        otherOutputs: 0,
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
    };
  }

  async isChipSwept(chip: ChipBalance): Promise<boolean> {
    const spent = await Promise.all(
      chip.utxos.map(({ txid, vout }) =>
        esploraClient.isOutputSpent(chip.chain, txid, vout, EXPLORER_TIMEOUT_MS),
      ),
    );
    const unspent = spent.filter(isSpent => !isSpent).length;

    logger.info(LOG_TAG, `${unspent} of ${chip.utxos.length} chip output(s) not reported spent`);
    return unspent === 0;
  }

  async fetchTxHex(txid: string, chain: ChipChain): Promise<string> {
    return esploraClient.txHex(chain, txid, EXPLORER_TIMEOUT_MS);
  }

  async broadcast(rawHex: string, chain: ChipChain): Promise<string> {
    return esploraClient.broadcast(chain, rawHex, BROADCAST_TIMEOUT_MS);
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
