import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useAquaToast, useCopyToClipboard } from '../../../components';
import { Asset, AssetId, useAmountValidation, useErrorMessage, useUtils } from '../../../services';
import { sms4satsInternalService, canCancelSms4SatsOrder } from '../Sms4SatsInternalService';
import { estimateSms4SatsFee, Sms4SatsFeeError } from '../feeEstimate';
import {
  Sms4SatsFlowState,
  type Sms4SatsState,
  type Sms4SatsCountry,
  type Sms4SatsService,
} from '../types';
import type { PluginSwapQuote, PluginFormatAPI } from '../../PluginContext';

export interface Sms4SatsOrder extends Sms4SatsState {
  format: PluginFormatAPI;
  assetTicker: string;
  summaryAmountDisplay: string;
  lbtcBalance: number;
  canCreateOrder: boolean;
  canCancelOrder: boolean;
  estimatedSwapFee: number | null;
  estimatedSwapFeeDisplay: string | null;
  requiredLbtcAmount: number | null;
  requiredLbtcAmountDisplay: string | null;
  amountDisplay: string;
  amountFiatDisplay: string | null;
  pricePreviewDisplay: string | null;
  pricePreviewFiatDisplay: string | null;
  hasSufficientLbtcBalance: boolean;
  isLoadingEstimateFee: boolean;
  feePreviewError: string | null;
  feePreviewNeedsFunds: boolean;
  isPayFromWalletDisabled: boolean;
  refreshSelection: () => Promise<void>;
  selectCountry: (country: Sms4SatsCountry) => Promise<void>;
  selectService: (service: Sms4SatsService) => Promise<void>;
  retryStorage: () => Promise<void>;
  forgetUnreadableOrders: () => Promise<void>;
  discardCheckout: () => Promise<void>;
  archiveOrder: () => Promise<void>;
  closeOrder: () => void;
  createOrder: () => Promise<string | null>;
  payFromWallet: () => Promise<void>;
  cancelOrder: () => Promise<void>;
  changeSelection: () => Promise<boolean>;
  openOrder: (id: string) => Promise<void>;
  deleteOrder: (id: string) => Promise<void>;
  copyToClipboard: (value: string, label: string) => void;
}

export function useSms4SatsOrder(service = sms4satsInternalService): Sms4SatsOrder {
  const { showToast } = useAquaToast();
  const copyToClipboard = useCopyToClipboard();
  const { formatError } = useErrorMessage();
  const ctx = service.getContext();
  const walletId = ctx.wallet.getCurrent()?.id ?? null;
  const { format: amountFormat, units, displayUnit, currency } = useUtils();
  const paymentAsset = Asset.fromId(AssetId.LBTC);
  const format = {
    ...ctx.format,
    cryptoSats: (sats: number) =>
      amountFormat.crypto(sats, paymentAsset, undefined, { withTicker: true }),
  };
  const [state, setState] = useState(() => service.getState());
  const [quote, setQuote] = useState<(PluginSwapQuote & { orderId: string }) | null>(null);
  const [isLoadingEstimateFee, setIsLoadingEstimateFee] = useState(false);
  const [feeFailure, setFeeFailure] = useState<Sms4SatsFeeError | null>(null);
  const [estimateRevision, setEstimateRevision] = useState(0);
  const [lbtcBalance, setLbtcBalance] = useState(() => ctx.balances.getLbtcBalance());
  useFocusEffect(
    useCallback(() => {
      const refresh = () => {
        setLbtcBalance(ctx.balances.getLbtcBalance());
        void service.refreshPriceIfNeeded();
      };
      refresh();
      const timer = setInterval(refresh, 5000);
      const unsubscribe = ctx.events.onAppForeground(refresh);
      return () => {
        clearInterval(timer);
        unsubscribe();
        service.cancelPriceQuote();
      };
    }, [ctx, service]),
  );
  useEffect(() => {
    setLbtcBalance(ctx.balances.getLbtcBalance());
  }, [ctx, state.nowMs]);

  useEffect(() => {
    const handleStateChange = () => setState(service.getState());
    const handleError = (message: string) => showToast(message, { force: true });
    service.on('stateChanged', handleStateChange);
    service.on('error', handleError);
    handleStateChange();
    return () => {
      service.off('stateChanged', handleStateChange);
      service.off('error', handleError);
    };
  }, [service, showToast]);

  const orderId = state.activeOrder?.orderId;
  const invoice = state.activeOrder?.invoice;
  const invoiceAmount = state.activeOrder?.priceSats;
  const retrySwapId = state.activeOrder?.paymentRetrySwapId;
  const needsNewInvoice = state.activeOrder?.paymentNeedsNewInvoice;
  useFocusEffect(
    useCallback(() => {
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      let loading = false;
      let retryable = false;
      setQuote(null);
      setFeeFailure(null);
      setIsLoadingEstimateFee(false);
      if (
        !orderId ||
        !invoice ||
        !invoiceAmount ||
        needsNewInvoice ||
        state.flowState !== Sms4SatsFlowState.INVOICE
      )
        return;
      const load = async () => {
        if (loading || controller.signal.aborted) return;
        if (timer) clearTimeout(timer);
        loading = true;
        retryable = false;
        setIsLoadingEstimateFee(true);
        setFeeFailure(null);
        try {
          const value = await estimateSms4SatsFee(
            ctx.payments,
            invoice,
            invoiceAmount,
            controller.signal,
            retrySwapId,
          );
          if (!controller.signal.aborted) setQuote({ ...value, orderId });
        } catch (error) {
          if (!controller.signal.aborted) {
            const failure = error instanceof Sms4SatsFeeError ? error : new Sms4SatsFeeError(false);
            setFeeFailure(failure);
            retryable = failure.retryable || failure.needsFunds;
            if (failure.retryable) timer = setTimeout(() => void load(), 30000);
          }
        } finally {
          loading = false;
          if (!controller.signal.aborted) setIsLoadingEstimateFee(false);
        }
      };
      void load();
      const unsubscribe = ctx.events.onAppForeground(() => {
        if (retryable && ctx.balances.getLbtcBalance() === lbtcBalance) void load();
      });
      return () => {
        controller.abort();
        if (timer) clearTimeout(timer);
        unsubscribe();
      };
    }, [
      ctx,
      orderId,
      invoice,
      invoiceAmount,
      state.flowState,
      estimateRevision,
      lbtcBalance,
      retrySwapId,
      needsNewInvoice,
    ]),
  );

  const activeOrder = state.activeOrder;
  const currentQuote = quote?.orderId === orderId ? quote : null;
  const { isValid: hasSufficientLbtcBalance } = useAmountValidation({
    amount: currentQuote?.totalCost ?? 0,
    balance: lbtcBalance,
    target: { kind: 'crypto', asset: paymentAsset, displayUnit, currency },
  });
  const fiat = activeOrder ? ctx.format.satoshisToFiat(activeOrder.priceSats) : null;
  const canCancelOrder = Boolean(
    activeOrder && canCancelSms4SatsOrder(activeOrder) && !state.isDispatchingPayment,
  );

  const payFromWallet = async () => {
    if (!currentQuote || !activeOrder || !hasSufficientLbtcBalance || isLoadingEstimateFee) return;
    await service.payOrder(currentQuote.totalCost, activeOrder.orderId);
    setEstimateRevision(value => value + 1);
  };
  return {
    ...state,
    format,
    assetTicker: units.getAssetUnitLabel(paymentAsset),
    summaryAmountDisplay: amountFormat.crypto(
      -(currentQuote?.totalCost ?? activeOrder?.priceSats ?? 0),
      paymentAsset,
    ),
    lbtcBalance,
    canCreateOrder:
      !state.storageRecoveryRequired &&
      !state.isCreatingOrder &&
      (state.hasPendingCheckout ||
        (!!state.selectedCountry &&
          !!state.selectedService &&
          state.quotedPriceSats !== null &&
          !state.isLoadingPrice)),
    canCancelOrder,
    estimatedSwapFee: currentQuote?.fees ?? null,
    estimatedSwapFeeDisplay: currentQuote ? format.cryptoSats(currentQuote.fees) : null,
    requiredLbtcAmount: currentQuote?.totalCost ?? null,
    requiredLbtcAmountDisplay: currentQuote ? format.cryptoSats(currentQuote.totalCost) : null,
    amountDisplay: activeOrder ? format.cryptoSats(activeOrder.priceSats) : '',
    amountFiatDisplay: fiat !== null ? ctx.format.fiat(fiat) : null,
    pricePreviewDisplay:
      state.quotedPriceSats !== null ? format.cryptoSats(state.quotedPriceSats) : null,
    pricePreviewFiatDisplay: (() => {
      const value =
        state.quotedPriceSats === null ? null : ctx.format.satoshisToFiat(state.quotedPriceSats);
      return value === null ? null : ctx.format.fiat(value);
    })(),
    hasSufficientLbtcBalance,
    isLoadingEstimateFee,
    feePreviewError: feeFailure ? formatError(feeFailure) : null,
    feePreviewNeedsFunds: feeFailure?.needsFunds ?? false,
    refreshSelection: () => service.refreshSelection(),
    isPayFromWalletDisabled:
      !hasSufficientLbtcBalance ||
      !activeOrder ||
      !!activeOrder.archived ||
      activeOrder.paymentStarted ||
      !!activeOrder.paymentNeedsNewInvoice ||
      activeOrder.snapshot.status !== 'pending_payment' ||
      state.isDispatchingPayment ||
      isLoadingEstimateFee,
    selectCountry: service.selectCountry.bind(service),
    selectService: service.selectService.bind(service),
    retryStorage: () => service.retryStorage(),
    forgetUnreadableOrders: () =>
      service.forgetUnreadableOrders(walletId, state.unreadableOrderIds),
    discardCheckout: () => service.discardCheckout(),
    archiveOrder: () => service.archiveOrder(),
    closeOrder: () => service.closeOrder(),
    createOrder: async () => {
      await service.createOrder();
      return service.getState().activeOrder?.orderId ?? null;
    },
    payFromWallet,
    cancelOrder: () => service.cancelOrder(),
    changeSelection: async () => {
      await service.changeSelection();
      return service.getState().flowState === Sms4SatsFlowState.SELECTION;
    },
    openOrder: (id: string) => service.openOrder(id),
    deleteOrder: (id: string) => service.deleteOrder(id),
    copyToClipboard,
  };
}
