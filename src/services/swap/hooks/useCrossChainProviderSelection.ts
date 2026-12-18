/** Shared by the Send and Receive flows so both apply the same selection rules. */

import { useCallback, useMemo, useState } from 'react';
import { Asset, AssetId } from '../../wallet/types';
import type { CrossChainQuoteMode, ServiceType } from '../types';
import {
  combinedProviderRange,
  filterProvidersForAmount,
  resolveSelectedProvider,
  type CrossChainLimitRange,
  type CrossChainProviderOption,
} from '../crossChainProviderSelection';
import { useCrossChainProviderOptions } from './useCrossChainProviderOptions';
import { logger } from '../../../utils/logger';

const LOG_TAG = 'useCrossChainProviderSelection';

/**
 * `offline` is a lookup that never reached the providers; `error` is one they failed;
 * `unavailable` means no provider supports the route or amount.
 */
export type CrossChainProviderSelectionStatus =
  | 'loading'
  | 'offline'
  | 'error'
  | 'unavailable'
  | 'ready';

export type CrossChainDirection = 'send' | 'receive';

/** Receive floats: AQUA holds no key on the deposit chain for the refund address a fixed order needs. */
export const CROSS_CHAIN_QUOTE_MODE: Readonly<Record<CrossChainDirection, CrossChainQuoteMode>> = {
  send: 'fixed',
  receive: 'variable',
};

export interface CrossChainProviderSelectionParams {
  direction: CrossChainDirection;
  altAssetId?: AssetId;
  amount?: number;
}

export interface CrossChainProviderSelection {
  options: CrossChainProviderOption[];
  range?: CrossChainLimitRange;
  status: CrossChainProviderSelectionStatus;
  selectedServiceType?: ServiceType;
  selectedOption?: CrossChainProviderOption;
  canSwitch: boolean;
  selectProvider: (serviceType: ServiceType) => void;
}

const crossChainRoute = (direction: CrossChainDirection, altAssetId?: AssetId) => {
  if (altAssetId === undefined || !Asset.fromId(altAssetId).isAltUsdt()) return undefined;
  return direction === 'send'
    ? { sendAssetId: AssetId.USDT_LIQUID, receiveAssetId: altAssetId }
    : { sendAssetId: altAssetId, receiveAssetId: AssetId.USDT_LIQUID };
};

export function useCrossChainProviderSelection({
  direction,
  altAssetId,
  amount,
}: CrossChainProviderSelectionParams): CrossChainProviderSelection {
  const route = crossChainRoute(direction, altAssetId);
  const { options, isLoading, failure } = useCrossChainProviderOptions(
    route?.sendAssetId,
    route?.receiveAssetId,
    CROSS_CHAIN_QUOTE_MODE[direction],
  );

  // A manual selection only holds for the amount it was made for.
  const [manualSelection, setManualSelection] = useState<{
    serviceType: ServiceType;
    amount?: number;
  }>();
  const preferred =
    manualSelection && manualSelection.amount === amount ? manualSelection.serviceType : undefined;

  const selectProvider = useCallback(
    (serviceType: ServiceType) => {
      logger.log(LOG_TAG, `Provider selected: ${serviceType}`);
      setManualSelection({ serviceType, amount });
    },
    [amount],
  );

  // Memoised: these feed an effect dependency downstream, so a fresh object on every
  // render would restart the receive flow in a loop.
  const eligible = useMemo(() => filterProvidersForAmount(options, amount), [options, amount]);
  // Full list, not `eligible`: Set Amount must reach amounts only the other provider takes.
  const range = useMemo(() => combinedProviderRange(options), [options]);
  const selectedServiceType = resolveSelectedProvider(eligible, preferred);
  const selectedOption = eligible.find(option => option.serviceType === selectedServiceType);
  const hasRoute = route !== undefined;

  const status: CrossChainProviderSelectionStatus = isLoading
    ? 'loading'
    : failure === 'network'
    ? 'offline'
    : failure === 'service'
    ? 'error'
    : hasRoute && eligible.length === 0
    ? 'unavailable'
    : 'ready';

  return {
    options: eligible,
    range,
    status,
    selectedServiceType,
    selectedOption,
    canSwitch: eligible.length > 1,
    selectProvider,
  };
}
