import { walletService } from '../wallet/WalletService';
import { feeEstimateService } from './FeeEstimateService';
import { sideswapPayjoinService } from '../swap/sideswap/payjoin/SideswapPayjoinService';
import { logger } from '../../utils/logger';
import { Asset, feeAssetIdFor } from '../wallet/types';
import { LIQUID_DEFAULT_FEE_RATE } from './constants';
import type { FeeRates } from './types';
import { resolveSendFeeQuote, withTaxiOption } from './sendFee';
import type { CustomFeeFloor, GdkFeeEstimate, SendFeeQuote } from './sendFee';
import { withFeeEstimateTimeout } from '../wallet/feeEstimateTimeout';

const LOG_TAG = 'quoteSendFee';

async function estimateTaxiFee(
  asset: Asset,
  amount: number,
  sendAll: boolean,
): Promise<number | null> {
  if (!asset.isUsdtLiquid() || !sideswapPayjoinService.isAvailable()) return null;
  try {
    // Bounded: this reads LWK's UTXOs through a serial queue, so a sync in flight would
    // otherwise hold the whole quote — and with it the slider — for the length of that scan.
    // The post-sync requote adds the Taxi option once it can be priced.
    return await withFeeEstimateTimeout(
      sideswapPayjoinService.estimateTaxiFeeUsdt(amount, sendAll),
    );
  } catch (error) {
    logger.warn(LOG_TAG, 'Taxi fee estimate failed:', error);
    return null;
  }
}

export async function quoteSendFee(params: {
  asset: Asset;
  address: string;
  amount: number;
  sendAll: boolean;
  customFeeFloor?: CustomFeeFloor;
}): Promise<SendFeeQuote> {
  const { asset, address, amount, sendAll, customFeeFloor } = params;
  const networkFeeAssetId = feeAssetIdFor(asset);
  const networkFeeAssetBalance = walletService.getBalance(networkFeeAssetId)?.spendable ?? 0;
  const assetBalance = walletService.getBalance(asset.id)?.spendable ?? 0;
  const isBtc = asset.isBTC();

  const [gdkResult, taxiResult, ratesResult] = await Promise.allSettled([
    networkFeeAssetBalance > 0
      ? // BTC is sized at 1 Sat/vB and every tier is priced from that vsize; Liquid at the flat rate.
        walletService.estimateFee({
          address,
          amount,
          assetId: asset.id,
          feeRate: isBtc ? 1 : LIQUID_DEFAULT_FEE_RATE,
          sendAll,
        })
      : Promise.resolve<GdkFeeEstimate | null>(null),
    estimateTaxiFee(asset, amount, sendAll),
    isBtc
      ? feeEstimateService.getCachedRates() ?? feeEstimateService.getBitcoinFeeRates()
      : Promise.resolve<FeeRates | null>(null),
  ]);

  // Only a BTC quote needs rates; without them nothing can be priced.
  if (ratesResult.status === 'rejected') throw ratesResult.reason;
  const gdkError = gdkResult.status === 'rejected' ? gdkResult.reason : null;
  if (gdkError) logger.warn(LOG_TAG, 'GDK fee estimate failed:', gdkError);

  return resolveSendFeeQuote({
    asset,
    sendAll,
    amount,
    gdkEstimate: gdkResult.status === 'fulfilled' ? gdkResult.value : null,
    gdkError,
    rates: ratesResult.value,
    taxiFee: taxiResult.status === 'fulfilled' ? taxiResult.value : null,
    networkFeeAssetBalance,
    assetBalance,
    customFeeFloor,
  });
}

/** Taxi estimate only (no second GDK dry run). Resolves the same quote object when Taxi is still unavailable. */
export async function requoteTaxi(
  quote: SendFeeQuote,
  params: { asset: Asset; amount: number; sendAll: boolean },
): Promise<SendFeeQuote> {
  const taxiFee = await estimateTaxiFee(params.asset, params.amount, params.sendAll);
  return withTaxiOption(quote, {
    ...params,
    taxiFee,
    assetBalance: walletService.getBalance(params.asset.id)?.spendable ?? 0,
  });
}
