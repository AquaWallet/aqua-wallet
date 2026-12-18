import { useCallback, useEffect, useState } from 'react';
import { useFirstLwkSync } from '../../lwk/useFirstLwkSync';
import { useLwk } from '../../lwk/useLwk';
import { useSpendableBalance } from '../../wallet/hooks/useWallet';
import { logger } from '../../../utils/logger';
import { feeAssetIdFor } from '../../wallet/types';
import type { Asset } from '../../wallet/types';
import { quoteSendFee, requoteTaxi } from '../quoteSendFee';
import { deriveRecipientAmount } from '../sendFee';
import type { CustomFeeFloor, SendFeeQuote, TaxiWait } from '../sendFee';
import { useFeeQuote } from './useFeeQuote';
import type { FeeQuoteState } from './useFeeQuote';

const LOG_TAG = 'useSendFee';

export interface UseSendFeeParams {
  asset: Asset;
  address: string;
  amount: number;
  /** True only for a greedy sweep; drives GDK is_greedy and the recipient math. */
  sendAll: boolean;
  /** false = idle with nothing quoted or selected (Lightning; a cross-chain order not yet created). */
  enabled: boolean;
  customFeeFloor?: CustomFeeFloor;
}

export interface UseSendFeeResult extends FeeQuoteState {
  /** Fee-exclusive: what the recipient gets. */
  recipientAmount: number;
  taxiWait: TaxiWait | null;
}

export function useSendFee({
  asset,
  address,
  amount,
  sendAll,
  enabled,
  customFeeFloor,
}: UseSendFeeParams): UseSendFeeResult {
  const fetchQuote = useCallback(
    () => quoteSendFee({ asset, address, amount, sendAll, customFeeFloor }),
    // Keyed on the quote inputs; asset enters by id so a fresh Asset instance never re-quotes.
    [asset.id, address, amount, sendAll, customFeeFloor],
  );
  const { fee, commitQuote, currentGeneration } = useFeeQuote({ fetchQuote, enabled });
  const { quote } = fee;
  const { walletState, status: lwkStatus } = useLwk();
  const spendableBalance = useSpendableBalance(asset);

  const taxiOffered = enabled && asset.isUsdtLiquid() && walletState?.openedFromDescriptor === true;
  const firstSync = useFirstLwkSync(taxiOffered);
  const lwkIdle = walletState?.hasSyncedOnce === true && !lwkStatus.isSyncing;
  const taxiPriced = quote?.options.some(option => option.choice.kind === 'taxi') ?? false;
  const [unpricedQuote, setUnpricedQuote] = useState<SendFeeQuote | null>(null);

  // Taxi is priced from LWK's coins, readable only between scans: a scan holds LWK's queue.
  useEffect(() => {
    if (!taxiOffered || !lwkIdle || quote === null || taxiPriced) {
      setUnpricedQuote(null);
      return;
    }
    const generation = currentGeneration();
    let cancelled = false;
    (async () => {
      let next = quote;
      try {
        next = await requoteTaxi(quote, { asset, amount, sendAll });
      } catch (error) {
        if (!cancelled) logger.error(LOG_TAG, 'Taxi recompute after sync failed:', error);
      }
      // A retry in flight has moved the generation on; the quote this was built from is superseded.
      if (cancelled || currentGeneration() !== generation) return;
      if (next === quote) setUnpricedQuote(quote);
      else commitQuote(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [taxiOffered, lwkIdle, quote, taxiPriced, asset, amount, sendAll]);

  const taxiWaitKind: TaxiWait['kind'] | null =
    !taxiOffered || quote === null || taxiPriced
      ? null
      : firstSync.failure
      ? 'syncFailed'
      : !lwkIdle || unpricedQuote !== quote
      ? 'syncing'
      : null;

  const retryQuote = fee.retry;
  const retryFirstSync = firstSync.retry;
  const retry = useCallback(() => {
    retryFirstSync();
    retryQuote();
  }, [retryFirstSync, retryQuote]);

  const recipientAmount = deriveRecipientAmount({
    assetId: asset.id,
    amount,
    sweep: sendAll,
    quote,
    selected: fee.selectedFee,
    spendableBalance,
  });

  return {
    ...fee,
    retry,
    recipientAmount,
    taxiWait:
      taxiWaitKind === null ? null : { kind: taxiWaitKind, feeAssetId: feeAssetIdFor(asset, true) },
  };
}
