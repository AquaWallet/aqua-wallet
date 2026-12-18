/**
 * Builds a fee-subsidised Liquid transaction (network fee paid in L-USDt instead of
 * L-BTC) on the wallet that `lwkService` already keeps synced — no second wallet and
 * no extra Electrum scan.
 *
 * The payjoin protocol itself (coin-selection, SideSwap Start/Sign round-trip, blinded
 * coinjoin PSET construction, signature merging) lives in the `sideswap_payjoin` Rust
 * crate, exposed on the LWK `Wollet` as `buildPayjoinTx` by our in-house build — the
 * same library that already holds the synced wallet.
 */

import { lwkService } from '../../../lwk/LwkService';
import { getUsdtAssetId, SIDESWAP_TAXI_FEE_USDT } from '../../../lwk/LwkConfig';
import type { UnblindedUtxo } from '../../../lwk/LwkTypes';
import { exchangeRateService } from '../../../price/ExchangeRateService';
import { CurrencyCode } from '../../../utils/types';
import { logger } from '../../../../utils/logger';
import {
  TaxiBalanceOutOfSyncError,
  TaxiVerificationError,
  isTaxiFeeApproved,
  maxApprovedTaxiFee,
} from './taxiVerification';

const LOG_TAG = 'SideswapPayjoinService';

/**
 * The weight model the pinned `sideswap_payjoin` crate prices the network fee with
 * (`sideswap_common::utxo_select`); the exact fee comes back from `buildTaxiTransaction`.
 * The wallet's inputs and its change are nested segwit (P2SH-P2WPKH), the app's Liquid account,
 * and the recipient is priced the same; SideSwap's input and its two outputs (its fee, its L-BTC
 * change) are native segwit, as the crate types every server coin and as Taxi transactions on
 * chain show.
 */
const TAXI_WEIGHT_TX_FIXED = 222;
const TAXI_WEIGHT_WALLET_INPUT = 367;
const TAXI_WEIGHT_WALLET_OUTPUT = 178 + 23 * 4;
const TAXI_WEIGHT_SERVER_INPUT = 275;
const TAXI_WEIGHT_SERVER_OUTPUT = 178 + 22 * 4;
const TAXI_SERVER_OUTPUTS = 2;
const TAXI_FEE_RATE = 0.1;

/** The wallet's inputs and blinded outputs; the server adds one input and two outputs. */
export interface TaxiTxShape {
  walletInputs: number;
  walletOutputs: number;
}

export function taxiNetworkFee({ walletInputs, walletOutputs }: TaxiTxShape): number {
  const weight =
    TAXI_WEIGHT_TX_FIXED +
    TAXI_WEIGHT_WALLET_INPUT * walletInputs +
    TAXI_WEIGHT_WALLET_OUTPUT * walletOutputs +
    TAXI_WEIGHT_SERVER_INPUT +
    TAXI_WEIGHT_SERVER_OUTPUT * TAXI_SERVER_OUTPUTS;
  return Math.ceil(Math.ceil(weight / 4) * TAXI_FEE_RATE);
}

/** The recipient plus USDt change; a send-all puts every USDt coin into the recipient alone. */
export function taxiTxShape(
  utxos: readonly UnblindedUtxo[],
  params: { amount: number; sendAll: boolean; usdtId: string },
): TaxiTxShape {
  const { amount, sendAll, usdtId } = params;
  const usdtUtxos = utxos
    .filter(utxo => utxo.assetId === usdtId)
    .sort((a, b) => Number(b.value - a.value));

  if (sendAll) {
    return { walletInputs: Math.max(usdtUtxos.length, 1), walletOutputs: 1 };
  }

  let count = 0;
  let sum = 0;
  for (const utxo of usdtUtxos) {
    if (sum >= amount) break;
    sum += Number(utxo.value);
    count += 1;
  }
  return { walletInputs: Math.max(count, 1), walletOutputs: 2 };
}

/**
 * Conservative fallback network-fee estimate in L-USDt smallest units (~0.36 USDt),
 * used when the BTC price is unavailable.
 */
const FALLBACK_NETWORK_FEE_USDT = 36_000_000;

export interface CreateTaxiTransactionParams {
  /** Amount to send, in L-USDt smallest units; a send-all sends what LWK holds, at most this. */
  amount: number;
  address: string;
  /** Spend the entire USDt balance (fee deducted from the recipient amount). */
  sendAll: boolean;
  approvedFee: number;
  walletId: string;
}

export interface TaxiTransactionResult {
  txHex: string;
  /** L-BTC network fee in sats (paid by the SideSwap server's input). */
  networkFee: number;
  /** USDt fee paid to SideSwap, in the asset's smallest unit. */
  assetFee: number;
  /** Blinding factors of other parties' outputs: never log it */
  blindingData?: string;
}

class SideswapPayjoinService {
  /**
   * Taxi is usable on a wallet opened from the GDK descriptor, once the first sync completed
   * (before that LWK sees no UTXOs).
   */
  isAvailable(): boolean {
    if (!lwkService.isReady()) {
      return false;
    }
    if (!lwkService.getWalletState()?.openedFromDescriptor) {
      logger.log(LOG_TAG, 'Taxi gated: LWK was not opened from the GDK descriptor');
      return false;
    }
    if (!lwkService.hasSyncedOnce()) {
      logger.log(LOG_TAG, 'Taxi gated: first LWK sync not complete yet — kicking sync');
      // Self-heal a failed initial sync — coalesces with any in-flight scan.
      lwkService.syncWallet().catch(error => {
        logger.error(LOG_TAG, 'Taxi availability re-sync failed:', error);
      });
      return false;
    }
    return true;
  }

  /**
   * Build, sign and extract a Taxi transaction. Returns the broadcast-ready tx hex plus
   * the fees for review. Does NOT broadcast — see WalletService.sendTaxiTransaction.
   */
  async createTaxiTransaction(params: CreateTaxiTransactionParams): Promise<TaxiTransactionResult> {
    const { amount, address, sendAll, approvedFee, walletId } = params;
    const assetId = getUsdtAssetId(lwkService.getNetworkType());
    if (sendAll) {
      await this.ensureLwkHolds(assetId, amount);
    }

    logger.info(LOG_TAG, `Creating taxi tx: ${amount}`);

    const build = await lwkService.buildTaxiTransaction({
      amount,
      address,
      assetId,
      sendAll,
      walletId,
    });
    if (build.kind === 'unapprovedSpend') {
      logger.error(LOG_TAG, 'Taxi build refused: it takes more from the wallet than the send', {
        assetId: build.assetId,
        amount: build.amount,
      });
      throw new TaxiVerificationError(
        `Taxi transaction would take ${build.amount} of ${build.assetId} from the wallet, more than the send`,
      );
    }
    const { txHex, networkFee, assetFee, blindingData } = build;
    this.verifyFee(assetFee, approvedFee);
    return { txHex, networkFee, assetFee, blindingData };
  }

  /**
   * The crate selects coins for the amount Review showed, so coins that arrived since then stay.
   * LWK syncs only after GDK reports a transaction and may not hold all of it yet: sync once,
   * then refuse rather than send less than the user confirmed.
   */
  private async ensureLwkHolds(usdtId: string, reviewed: number): Promise<void> {
    const before = await this.heldUsdt(usdtId);
    if (before >= reviewed) return;

    logger.info(LOG_TAG, 'Send-all: LWK holds less L-USDt than Review showed, syncing', {
      reviewed,
      held: before,
    });
    await lwkService.syncWallet();
    const held = await this.heldUsdt(usdtId);
    if (held < reviewed) {
      throw new TaxiBalanceOutOfSyncError(reviewed, held);
    }
  }

  private async heldUsdt(usdtId: string): Promise<number> {
    const utxos = await lwkService.getUnblindedUtxos();
    return Number(
      utxos.filter(utxo => utxo.assetId === usdtId).reduce((sum, utxo) => sum + utxo.value, 0n),
    );
  }

  private verifyFee(assetFee: number, approvedFee: number): void {
    if (isTaxiFeeApproved(assetFee, approvedFee)) return;
    const ceiling = maxApprovedTaxiFee(approvedFee);
    logger.error(LOG_TAG, 'Taxi build refused: fee above the approved estimate', {
      assetFee,
      approvedFee,
      ceiling,
    });
    throw new TaxiVerificationError(
      `Taxi fee of ${assetFee} exceeds the approved ${approvedFee} (ceiling ${ceiling})`,
      { assetFee, approvedFee, ceiling },
    );
  }

  async estimateTaxiFeeUsdt(amount: number, sendAll: boolean): Promise<number> {
    const networkFeeUsdt = await this.estimateNetworkFeeUsdt(amount, sendAll);
    return SIDESWAP_TAXI_FEE_USDT + networkFeeUsdt;
  }

  private async estimateNetworkFeeUsdt(amount: number, sendAll: boolean): Promise<number> {
    try {
      const shape = taxiTxShape(await lwkService.getUnblindedUtxos(), {
        amount,
        sendAll,
        usdtId: getUsdtAssetId(lwkService.getNetworkType()),
      });
      const networkFee = taxiNetworkFee(shape);

      // Convert L-BTC sats → L-USDt smallest units. Both have 8 decimals, so the
      // 1e8 scaling factors cancel: usdtSmallestUnit = sats * btcPriceUsd.
      const btcPriceUsd = (await exchangeRateService.getRateForCurrency(CurrencyCode.USD)).rate;
      return Math.ceil(networkFee * btcPriceUsd);
    } catch (error) {
      logger.warn(LOG_TAG, 'Falling back to default taxi network fee estimate:', error);
      return FALLBACK_NETWORK_FEE_USDT;
    }
  }
}

export const sideswapPayjoinService = new SideswapPayjoinService();
