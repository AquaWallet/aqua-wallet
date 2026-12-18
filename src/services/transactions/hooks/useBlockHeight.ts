/**
 * Reactive current block height for an asset's network.
 *
 * - Subscribes once to the network's `'block'` event, keyed off the derived
 *   isUnknown/isLiquid booleans (not the asset reference) so switching between assets
 *   on the same network doesn't re-subscribe
 * - Callers feed this into confirmation counts so they tick live on each block, without
 *   waiting on the async TRANSACTIONS_UPDATED refetch
 */

import { useState, useEffect } from 'react';
import { appService } from '../../appService';
import { Asset } from '../../wallet/types';

interface BlockHeightReading {
  isLiquid: boolean;
  height: number;
}

export function useBlockHeight(asset: Asset): number {
  const isUnknown = asset.isUnknown();
  const isLiquid = asset.isLiquidNetwork();

  // Track the network to avoid returning stale block heights after an asset switch.
  const [reading, setReading] = useState<BlockHeightReading | null>(() =>
    isUnknown ? null : { isLiquid, height: appService.getCurrentBlockHeight(asset) },
  );

  useEffect(() => {
    if (isUnknown) return;
    const network = isLiquid ? appService.getLiquidNetwork() : appService.getBitcoinNetwork();
    if (!network) return;

    const update = () => setReading({ isLiquid, height: network.getCurrentBlockHeight() });
    update(); // sync immediately — height may have advanced before we subscribed

    network.on('block', update);
    return () => {
      network.off('block', update);
    };
  }, [isUnknown, isLiquid]);

  if (isUnknown) return 0;
  return reading?.isLiquid === isLiquid ? reading.height : appService.getCurrentBlockHeight(asset);
}
