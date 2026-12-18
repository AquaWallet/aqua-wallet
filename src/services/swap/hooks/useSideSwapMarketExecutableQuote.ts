import { useIsFocused } from '@react-navigation/native';
import type { SwapOrder } from '../types';
import { swapService } from '../SwapService';
import { getSideSwapWebSocket } from '../sideswap';
import {
  useMarketQuoteStream,
  type MarketQuoteStreamSource,
  type UseMarketQuoteStreamResult,
} from './useMarketQuoteStream';

const SIDESWAP_QUOTE_STREAM_SOURCE: MarketQuoteStreamSource = {
  start: handlers => swapService.startSideSwapMarketQuoteStream(handlers),
  onConnected: listener => {
    const ws = getSideSwapWebSocket();
    ws.on('connected', listener);
    return () => {
      ws.off('connected', listener);
    };
  },
};

export interface UseSideSwapMarketExecutableQuoteOptions {
  enabled: boolean;
  order: SwapOrder;
  updatePendingOrder: (updates: Partial<SwapOrder>) => void;
}

export function useSideSwapMarketExecutableQuote(
  options: UseSideSwapMarketExecutableQuoteOptions,
): UseMarketQuoteStreamResult {
  const isFocused = useIsFocused();
  return useMarketQuoteStream({
    active: options.enabled && isFocused,
    order: options.order,
    updatePendingOrder: options.updatePendingOrder,
    source: SIDESWAP_QUOTE_STREAM_SOURCE,
  });
}
