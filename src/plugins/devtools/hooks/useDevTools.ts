import { useCallback, useEffect, useState } from 'react';
import { logger } from '../../../utils/logger';
import { devToolsInternalService } from '../DevToolsInternalService';
import type {
  PluginLightningInvoice,
  PluginSwapQuote,
  PluginWalletInfo,
} from '../../PluginContext';

const LOG_TAG = 'useDevTools';

export interface InvoiceDecodeResult {
  invoice: PluginLightningInvoice | null;
  quote: PluginSwapQuote | null;
  isLoadingQuote: boolean;
  error: string | null;
}

export function useDevTools() {
  const ctx = devToolsInternalService.getContext();

  const [wallet, setWallet] = useState<PluginWalletInfo | null>(
    devToolsInternalService.getCurrentWallet(),
  );
  const [lbtcBalance, setLbtcBalance] = useState<number>(ctx.balances.getLbtcBalance());
  const [foregroundCount, setForegroundCount] = useState(0);
  const [invoiceInput, setInvoiceInput] = useState('');
  const [decodeResult, setDecodeResult] = useState<InvoiceDecodeResult>({
    invoice: null,
    quote: null,
    isLoadingQuote: false,
    error: null,
  });

  useEffect(() => {
    return devToolsInternalService.subscribe(w => {
      setWallet(w);
      setLbtcBalance(ctx.balances.getLbtcBalance());
    });
  }, [ctx]);

  useEffect(() => {
    return ctx.events.onAppForeground(() => {
      setForegroundCount(c => c + 1);
      setLbtcBalance(ctx.balances.getLbtcBalance());
    });
  }, [ctx]);

  const decodeInvoice = useCallback(async () => {
    if (!invoiceInput.trim()) return;

    const invoice = ctx.payments.decodeLightningInvoice(invoiceInput.trim());
    if (!invoice) {
      setDecodeResult({
        invoice: null,
        quote: null,
        isLoadingQuote: false,
        error: 'Invalid invoice',
      });
      return;
    }

    setDecodeResult({ invoice, quote: null, isLoadingQuote: invoice.amount !== null, error: null });

    if (invoice.amount === null) return;

    try {
      const quote = await ctx.payments.getSwapQuote(invoiceInput.trim());
      setDecodeResult(prev => ({ ...prev, quote, isLoadingQuote: false }));
    } catch (error) {
      logger.warn(LOG_TAG, 'Quote fetch failed', error);
      const message = error instanceof Error ? error.message : 'Could not fetch quote';
      setDecodeResult(prev => ({ ...prev, isLoadingQuote: false, error: message }));
    }
  }, [ctx, invoiceInput]);

  return {
    wallet,
    lbtcBalance,
    foregroundCount,
    invoiceInput,
    setInvoiceInput,
    decodeResult,
    decodeInvoice,
    format: ctx.format,
  };
}
