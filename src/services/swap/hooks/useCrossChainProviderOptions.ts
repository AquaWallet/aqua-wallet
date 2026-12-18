/**
 * The route runs in both directions: Send passes L-USDt → alt-USDt, Receive
 * passes alt-USDt → L-USDt.
 */

import { useState, useEffect } from 'react';
import { Asset, AssetId } from '../../wallet/types';
import {
  sortByProviderPreference,
  type CrossChainLimitRange,
  type CrossChainProviderOption,
} from '../crossChainProviderSelection';
import { useSwap } from './useSwap';
import type { CrossChainQuoteMode } from '../types';
import { connectivityService } from '../../connectivity/ConnectivityService';
import { isNetworkUnavailableError } from '../../errors/NetworkUnavailableError';
import { logger } from '../../../utils/logger';

const LOG_TAG = 'useCrossChainProviderOptions';

const NO_OPTIONS: CrossChainProviderOption[] = [];

export type { CrossChainLimitRange, CrossChainProviderOption };

/** `network` means we never reached the providers; `service` means they answered badly. */
export type CrossChainLookupFailure = 'network' | 'service';

export interface CrossChainProviderOptionsResult {
  options: CrossChainProviderOption[];
  isLoading: boolean;
  failure?: CrossChainLookupFailure;
}

interface LoadedRoute {
  routeKey: string;
  options: CrossChainProviderOption[];
  failure?: CrossChainLookupFailure;
}

/**
 * A dead provider host rejects exactly like a dead connection does, so the error shape alone
 * cannot tell them apart. Blaming the user's network needs the device to agree it is offline.
 */
const classifyFailure = (errors: unknown[]): CrossChainLookupFailure =>
  errors.length > 0 &&
  errors.every(isNetworkUnavailableError) &&
  !connectivityService.getIsConnected()
    ? 'network'
    : 'service';

const buildRouteKey = (
  sendAssetId: AssetId | undefined,
  receiveAssetId: AssetId | undefined,
  mode: CrossChainQuoteMode,
): string | null =>
  sendAssetId !== undefined && receiveAssetId !== undefined
    ? `${sendAssetId}->${receiveAssetId}:${mode}`
    : null;

/** An undefined asset id means this isn't a cross-chain route: nothing is loaded. */
export function useCrossChainProviderOptions(
  sendAssetId: AssetId | undefined,
  receiveAssetId: AssetId | undefined,
  mode: CrossChainQuoteMode,
): CrossChainProviderOptionsResult {
  const { getAvailableCrossChainProviders, getCrossChainProviderLimits } = useSwap();

  const routeKey = buildRouteKey(sendAssetId, receiveAssetId, mode);
  const [loaded, setLoaded] = useState<LoadedRoute | null>(null);

  useEffect(() => {
    if (routeKey === null || sendAssetId === undefined || receiveAssetId === undefined) {
      return;
    }

    const sendAsset = Asset.fromId(sendAssetId);
    const receiveAsset = Asset.fromId(receiveAssetId);

    let cancelled = false;

    const fetchOptions = async () => {
      try {
        const available = await getAvailableCrossChainProviders();
        if (cancelled) return;

        const lookupErrors: unknown[] = [];
        const usable = sortByProviderPreference(
          (
            await Promise.all(
              available.map(async (provider): Promise<CrossChainProviderOption | null> => {
                try {
                  const limits = await getCrossChainProviderLimits(
                    provider.serviceType,
                    sendAsset,
                    receiveAsset,
                    mode,
                  );
                  return { serviceType: provider.serviceType, name: provider.name, ...limits };
                } catch (err) {
                  logger.error(LOG_TAG, `Limits fetch failed for ${provider.serviceType}`, err);
                  lookupErrors.push(err);
                  return null;
                }
              }),
            )
          ).filter(option => option !== null),
        );
        if (cancelled) return;

        // An empty list would read as "no provider serves this route", not as a failure.
        const failure =
          available.length > 0 && usable.length === 0 ? classifyFailure(lookupErrors) : undefined;

        setLoaded({ routeKey, options: usable, failure });
        logger.log(LOG_TAG, `Loaded ${usable.length} provider option(s) for ${routeKey}`, {
          providers: usable.map(option => option.serviceType).join(', '),
        });
      } catch (err) {
        if (cancelled) return;
        logger.error(LOG_TAG, 'Failed to load providers', err);
        setLoaded({ routeKey, options: [], failure: classifyFailure([err]) });
      }
    };

    fetchOptions();

    return () => {
      cancelled = true;
    };
  }, [
    routeKey,
    sendAssetId,
    receiveAssetId,
    mode,
    getAvailableCrossChainProviders,
    getCrossChainProviderLimits,
  ]);

  // Only a load tagged with the current route counts, so a previous route's options
  // can never be read as this one's.
  const current = loaded?.routeKey === routeKey ? loaded : null;

  return {
    options: current?.options ?? NO_OPTIONS,
    isLoading: routeKey !== null && current === null,
    failure: current?.failure,
  };
}
