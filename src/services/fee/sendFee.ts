import { TransactionPriority } from './types';
import type { FeeRates } from './types';
import {
  BITCOIN_MIN_FEE_RATE,
  ESTIMATED_BITCOIN_SEND_VSIZE,
  ESTIMATED_LIQUID_SEND_NETWORK_FEE,
  LIQUID_DEFAULT_FEE_RATE,
} from './constants';
import { isInsufficientFundsError } from '../gdk/errors';
import { Asset, AssetId, feeAssetIdFor } from '../wallet/types';

export function feeForRate(feeRate: number, vsize: number): number {
  return Math.ceil(feeRate * vsize);
}

/** BTC: the live Standard tier, or the minimum rate when no rates are cached. Liquid: the flat rate. */
export function defaultSendFeeRate(asset: Asset, rates: FeeRates | null): number {
  return asset.isBTC()
    ? rates?.[TransactionPriority.STANDARD] ?? BITCOIN_MIN_FEE_RATE
    : LIQUID_DEFAULT_FEE_RATE;
}

export type FeeChoice =
  | { kind: 'tier'; priority: TransactionPriority } // BTC
  | { kind: 'custom'; feeRate: number } // BTC, integer Sat/vB from CustomFeeScreen
  | { kind: 'lbtc' } // Liquid, fee in the policy asset
  | { kind: 'taxi' }; // L-USDt, fee in L-USDt via SideSwap Taxi

/** GDK dry-run result. Structurally identical to WalletService.estimateFee's inline return type; declared here so the fee module does not depend on WalletService. */
export interface GdkFeeEstimate {
  fee: number;
  vsize: number;
  /** Recipient amount GDK resolved; for a greedy sweep, the actual swept output. */
  sendAmount: number;
}

export type SendFeeOption = {
  choice: FeeChoice;
  feeAssetId: AssetId;
  /** Smallest units of feeAssetId. */
  feeAmount: number;
  /**
   * Can actually pay. lbtc: a real GDK estimate exists AND the L-BTC balance covers it.
   * tier/custom: the fee fits `feeBudget` (tiers are always true, unaffordable ones are omitted).
   * taxi: sendAll ? assetBalance > taxiFee : assetBalance >= amount + taxiFee.
   */
  isEnabled: boolean;
} & (
  | {
      build: 'gdk';
      feeRate: number;
      /** BTC: the tier whose confirmation time the rate gets; null for L-BTC and for a custom rate below Economy. */
      speed: TransactionPriority | null;
    }
  // LWK Taxi build; SideSwap prices it, there is no rate to send
  | { build: 'taxi'; feeRate: null; speed: null }
);

export type SendFeeQuoteError =
  /** Nothing can pay. BTC: amount + the cheapest fee (fee alone for a sweep) exceeds the balance; Liquid: neither L-BTC nor Taxi. */
  | {
      kind: 'insufficientFee';
      feeAssetId: AssetId;
      balance: number;
      /** null when GDK found the send short but the estimate fits the balance. */
      required: number | null;
      requiredIsEstimate?: boolean;
    }
  /** GDK (or the rates fetch) failed and nothing else can pay. */
  | { kind: 'estimateFailed'; cause: unknown };

export interface TaxiWait {
  kind: 'syncing' | 'syncFailed';
  feeAssetId: AssetId;
}

/** A BTC shortfall gets the InsufficientBalanceSheet, never the inline fee card. */
export function feeShortfallShownAsSheet(
  error: SendFeeQuoteError | null,
): error is Extract<SendFeeQuoteError, { kind: 'insufficientFee' }> {
  return error?.kind === 'insufficientFee' && error.feeAssetId === AssetId.BTC;
}

export type SendFeeCard =
  | { kind: 'estimateFailed'; cause: unknown }
  | { kind: 'taxiSyncFailed' }
  | { kind: 'insufficientFee' };

export function sendFeeCard(fee: {
  error: SendFeeQuoteError | null;
  selectedFee: SendFeeOption | null;
  taxiWait: TaxiWait | null;
}): SendFeeCard | null {
  const { error, selectedFee, taxiWait } = fee;
  if (error?.kind === 'estimateFailed') return { kind: 'estimateFailed', cause: error.cause };
  if (taxiWait?.kind === 'syncFailed') return { kind: 'taxiSyncFailed' };
  const taxiMayStillPay = taxiWait !== null;
  const shortfall = error !== null && !feeShortfallShownAsSheet(error) && !taxiMayStillPay;
  return shortfall || selectedFee?.isEnabled === false ? { kind: 'insufficientFee' } : null;
}

/** Everything one estimation produced. Replaced wholesale by a retry, extended by withTaxiOption. */
export interface SendFeeQuote {
  /** GDK vsize; null when GDK produced nothing usable (custom fee then unavailable). */
  vsize: number | null;
  /** sendAll only: GDK's greedy output, plus its fee when the fee is paid in the sent asset (BTC, L-BTC). */
  sweepTotal: number | null;
  networkFeeAssetId: AssetId;
  /** BTC: what is left for the fee after the amount (the whole balance for a sweep). */
  feeBudget: number;
  /** The BTC tier rates the options were priced with; null for Liquid. */
  rates: FeeRates | null;
  /** [economy?, standard, priority?] (a tier sharing Standard's rate is dropped, unaffordable tiers omitted) or [lbtc, taxi?]. */
  options: SendFeeOption[];
  /** BTC: Standard, else the cheapest affordable tier. Liquid: first enabled option. Null on `error` or when only a custom rate fits. */
  defaultChoice: FeeChoice | null;
  /** Floor for a custom rate; null when custom rates are not offered (Liquid, or no vsize). */
  minCustomFeeRate: number | null;
  error: SendFeeQuoteError | null;
}

/** Raw facts the orchestrator gathers; the resolver is a pure function of these. */
export interface SendFeeQuoteInputs {
  asset: Asset;
  sendAll: boolean;
  /** Requested recipient amount in the sent asset's smallest units. */
  amount: number;
  gdkEstimate: GdkFeeEstimate | null;
  gdkError: unknown;
  /** BTC only; null for Liquid. */
  rates: FeeRates | null;
  /** null = Taxi unavailable (not L-USDt, or LWK not synced). */
  taxiFee: number | null;
  networkFeeAssetBalance: number;
  /** Spendable balance of the sent asset (Taxi affordability). */
  assetBalance: number;
}

/** The fastest tier a BTC rate keeps up with; null below Economy, which has no expected time. */
function tierForFeeRate(feeRate: number, rates: FeeRates): TransactionPriority | null {
  const tiers = [
    TransactionPriority.PRIORITY,
    TransactionPriority.STANDARD,
    TransactionPriority.ECONOMY,
  ];
  return tiers.find(priority => feeRate >= rates[priority]) ?? null;
}

/** Standard when offered, else the cheapest tier left. */
export function defaultTierChoice(options: SendFeeOption[]): FeeChoice | null {
  const standard = options.find(
    option =>
      option.choice.kind === 'tier' && option.choice.priority === TransactionPriority.STANDARD,
  );
  return (standard ?? options[0])?.choice ?? null;
}

function taxiOption(
  asset: Asset,
  sendAll: boolean,
  amount: number,
  taxiFee: number,
  assetBalance: number,
): SendFeeOption {
  return {
    choice: { kind: 'taxi' },
    feeAssetId: feeAssetIdFor(asset, true),
    feeAmount: taxiFee,
    isEnabled: sendAll ? assetBalance > taxiFee : assetBalance >= amount + taxiFee,
    build: 'taxi',
    feeRate: null,
    speed: null,
  };
}

function liquidResolution(
  options: SendFeeOption[],
  gdkError: unknown,
  balance: number,
): Pick<SendFeeQuote, 'defaultChoice' | 'error'> {
  const defaultChoice = options.find(option => option.isEnabled)?.choice ?? null;
  if (defaultChoice) return { defaultChoice, error: null };
  return {
    defaultChoice: null,
    error:
      gdkError && !isInsufficientFundsError(gdkError)
        ? { kind: 'estimateFailed', cause: gdkError }
        : {
            kind: 'insufficientFee',
            feeAssetId: options[0].feeAssetId,
            balance,
            required: options[0].feeAmount,
          },
  };
}

export function resolveSendFeeQuote(inputs: SendFeeQuoteInputs): SendFeeQuote {
  const {
    asset,
    sendAll,
    amount,
    gdkEstimate,
    gdkError,
    rates,
    taxiFee,
    networkFeeAssetBalance,
    assetBalance,
  } = inputs;
  const networkFeeAssetId = feeAssetIdFor(asset);
  const usable = gdkEstimate !== null && gdkEstimate.vsize > 0;
  const vsize = usable ? gdkEstimate.vsize : null;
  const sweepTotal =
    sendAll && usable && gdkEstimate.sendAmount > 0
      ? gdkEstimate.sendAmount + (networkFeeAssetId === asset.id ? gdkEstimate.fee : 0)
      : null;
  const reservedForAmount = networkFeeAssetId === asset.id && !sendAll ? amount : 0;
  const base = {
    vsize,
    sweepTotal,
    networkFeeAssetId,
    feeBudget: networkFeeAssetBalance - reservedForAmount,
    rates: asset.isBTC() ? rates : null,
  };

  if (asset.isBTC()) {
    // GDK sizes nothing unaffordable: the dry run fails, or is skipped at a zero balance.
    const shortOfFunds =
      vsize === null &&
      (isInsufficientFundsError(gdkError) ||
        (gdkEstimate === null && !gdkError && !(networkFeeAssetBalance > 0)));
    const pricingVsize = vsize ?? (shortOfFunds ? ESTIMATED_BITCOIN_SEND_VSIZE : null);
    if (pricingVsize === null || rates === null) {
      const cause =
        pricingVsize === null ? gdkError ?? new Error('no vsize') : new Error('no fee rates');
      return {
        ...base,
        options: [],
        defaultChoice: null,
        minCustomFeeRate: null,
        error: { kind: 'estimateFailed', cause },
      };
    }
    const tier = (priority: TransactionPriority): Extract<SendFeeOption, { build: 'gdk' }> => ({
      choice: { kind: 'tier', priority },
      feeAssetId: networkFeeAssetId,
      feeAmount: feeForRate(rates[priority], pricingVsize),
      isEnabled: true,
      build: 'gdk',
      feeRate: rates[priority],
      speed: priority,
    });
    const standard = tier(TransactionPriority.STANDARD);
    // A quiet mempool gives neighbouring tiers the same rate; Standard is the one kept.
    const visible = [
      tier(TransactionPriority.ECONOMY),
      standard,
      tier(TransactionPriority.PRIORITY),
    ].filter(
      option =>
        option === standard ||
        (option.feeRate !== standard.feeRate && option.feeRate >= rates.minimum),
    );
    const options = shortOfFunds
      ? []
      : visible.filter(option => option.feeAmount <= base.feeBudget);
    // The minimum custom rate sets the shortfall, so the Custom tile stays when no tier fits.
    const cheapestFee = Math.min(visible[0].feeAmount, feeForRate(rates.minimum, pricingVsize));
    const required = reservedForAmount + cheapestFee;
    return {
      ...base,
      options,
      defaultChoice: defaultTierChoice(options),
      minCustomFeeRate: vsize === null ? null : rates.minimum,
      error:
        options.length > 0 || (vsize !== null && required <= networkFeeAssetBalance)
          ? null
          : {
              kind: 'insufficientFee',
              feeAssetId: networkFeeAssetId,
              balance: networkFeeAssetBalance,
              required: required > networkFeeAssetBalance ? required : null,
              requiredIsEstimate: shortOfFunds,
            },
    };
  }

  const lbtcFee = usable ? gdkEstimate.fee : ESTIMATED_LIQUID_SEND_NETWORK_FEE;
  const lbtc: SendFeeOption = {
    choice: { kind: 'lbtc' },
    feeAssetId: networkFeeAssetId,
    feeAmount: lbtcFee,
    isEnabled: usable && networkFeeAssetBalance >= lbtcFee,
    build: 'gdk',
    feeRate: LIQUID_DEFAULT_FEE_RATE,
    speed: null,
  };
  const options =
    taxiFee !== null ? [lbtc, taxiOption(asset, sendAll, amount, taxiFee, assetBalance)] : [lbtc];
  return {
    ...base,
    options,
    minCustomFeeRate: null,
    ...liquidResolution(options, gdkError, networkFeeAssetBalance),
  };
}

/** Post-LWK-sync recompute. Returns the SAME object when Taxi is still unavailable, so the caller can skip a state commit. */
export function withTaxiOption(
  quote: SendFeeQuote,
  params: Pick<SendFeeQuoteInputs, 'asset' | 'sendAll' | 'amount' | 'taxiFee' | 'assetBalance'>,
): SendFeeQuote {
  if (params.taxiFee === null) return quote;
  const options = [
    ...quote.options.filter(option => option.choice.kind !== 'taxi'),
    taxiOption(params.asset, params.sendAll, params.amount, params.taxiFee, params.assetBalance),
  ];
  const defaultChoice = options.find(option => option.isEnabled)?.choice ?? null;
  // The pre-sync error came from the same GDK facts; it only clears once something can pay.
  return { ...quote, options, defaultChoice, error: defaultChoice ? null : quote.error };
}

/** Compares against the choices that appear in `quote.options`, which never include a custom rate. */
function sameChoice(a: FeeChoice, b: Exclude<FeeChoice, { kind: 'custom' }>): boolean {
  if (a.kind !== b.kind) return false;
  return a.kind === 'tier' && b.kind === 'tier' ? a.priority === b.priority : true;
}

/** Non-custom picks return the object from quote.options, so a consumer may compare by reference. */
export function applyFeeChoice(quote: SendFeeQuote, choice: FeeChoice): SendFeeOption | null {
  if (choice.kind === 'custom') {
    if (quote.vsize === null || quote.minCustomFeeRate === null || quote.rates === null) {
      return null;
    }
    const feeAmount = feeForRate(choice.feeRate, quote.vsize);
    return {
      choice,
      feeAssetId: quote.networkFeeAssetId,
      feeAmount,
      isEnabled: feeAmount <= quote.feeBudget,
      build: 'gdk',
      feeRate: choice.feeRate,
      speed: tierForFeeRate(choice.feeRate, quote.rates),
    };
  }
  return quote.options.find(option => sameChoice(option.choice, choice)) ?? null;
}

/** A custom pick survives while a vsize exists (a disabled custom stays selected so the page can explain it); any other pick survives only while enabled. */
export function reconcileChoice(quote: SendFeeQuote, choice: FeeChoice | null): FeeChoice | null {
  const selected = choice ? applyFeeChoice(quote, choice) : null;
  if (choice && selected && (choice.kind === 'custom' || selected.isEnabled)) return choice;
  return quote.defaultChoice;
}

export function deriveRecipientAmount(params: {
  assetId: AssetId;
  amount: number;
  sweep: boolean;
  quote: SendFeeQuote | null;
  selected: SendFeeOption | null;
  spendableBalance: number;
}): number {
  const { assetId, amount, sweep, quote, selected, spendableBalance } = params;
  if (!sweep || !selected) return amount;
  // The LWK Taxi build takes the USDt fee out of the pinned recipient output.
  if (selected.build === 'taxi') return Math.max(0, amount - selected.feeAmount);
  const sweepTotal = quote?.sweepTotal ?? null;
  // BTC / L-BTC: the fee comes out of the swept total.
  if (selected.feeAssetId === assetId)
    return Math.max(0, (sweepTotal ?? spendableBalance) - selected.feeAmount);
  // L-USDt paying its fee in L-BTC deducts nothing from the sent asset.
  return sweepTotal ?? amount;
}
