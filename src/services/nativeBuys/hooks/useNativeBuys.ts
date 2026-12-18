import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { nativeBuysService } from '../NativeBuysService';
import { useApp } from '../../useApp';
import { useAccount } from '../../account/useAccount';
import { useWalletSettings } from '../../settings/hooks/useWalletSettings';
import { useUtils } from '../../utils/useUtils';
import { useExchangeRate } from '../../price/hooks/useExchangeRate';
import { useCountdown } from '../../../hooks/useCountdown';
import { getCurrencyForRegion } from '../../utils/helpers';
import { DisplayUnit } from '../../utils';
import { Asset, AssetId } from '../../wallet/types';
import type { CurrencyCode } from '../../utils/types';
import { parseRampProvider } from '../types';
import type { NativeBuysQuote } from '../types';
import { getAllProviderHandlers } from '../providers';
import type { NativeBuysProviderContext } from '../providers';
import { logger } from '../../../utils/logger';

const LOG_TAG = 'useNativeBuys';
const QUOTE_DEBOUNCE_MS = 300;
const QUOTE_EXPIRY_SECONDS = 30;
const BTC_ASSET = Asset.fromId(AssetId.BTC);
// Logged out, providers that need a JAN3 session show no price until the user signs in.
const HIDDEN_PRICE = { rate: '', payout: '' } satisfies Partial<NativeBuysQuote>;

function getAvailableHandlers(ctx: NativeBuysProviderContext) {
  return getAllProviderHandlers().filter(handler => handler.isAvailable(ctx));
}

// Providers without a quote API contribute their own row; backend-quoted ones return null.
function getSyntheticQuotes(ctx: NativeBuysProviderContext): NativeBuysQuote[] {
  return getAvailableHandlers(ctx)
    .map(handler => handler.buildQuote(ctx))
    .filter((quote): quote is NativeBuysQuote => quote !== null);
}

function hasBackendQuotedProvider(ctx: NativeBuysProviderContext): boolean {
  return getAvailableHandlers(ctx).some(handler => handler.buildQuote(ctx) === null);
}

// Quotes without a payout have no rate to compare, so they can never be the best offer.
function sortQuotesByPayout(quotes: NativeBuysQuote[]): NativeBuysQuote[] {
  return [...quotes].sort((a, b) => {
    const payoutA = parseFloat(a.payout);
    const payoutB = parseFloat(b.payout);
    const validA = isFinite(payoutA) && payoutA > 0;
    const validB = isFinite(payoutB) && payoutB > 0;
    if (validA && validB) return payoutB - payoutA;
    if (validA) return -1;
    if (validB) return 1;
    return 0;
  });
}

export interface UseNativeBuysResult {
  fiatCurrency: CurrencyCode | null;
  region: string | null;
  /** Sorted best-first; `activeQuote` is the head. */
  quotes: NativeBuysQuote[];
  activeQuote: NativeBuysQuote | null;
  isLoadingQuote: boolean;
  quoteError: boolean;
  secondsRemaining: number | null;
  /** From the best quote, or the reference rate while no provider quotes a payout. */
  payoutAmount: number | null;
  /** Keyed by provider slug; a missing provider has not resolved yet or has no check. */
  verificationRequiredByProvider: Record<string, boolean>;
  /** Keyed by provider slug; true when the provider needs a JAN3 session the user doesn't have. */
  loginRequiredByProvider: Record<string, boolean>;
}

export function useNativeBuys(fiatAmount: number = 0): UseNativeBuysResult {
  const { currentWallet } = useApp();
  const { region, referenceCurrency } = useWalletSettings(currentWallet?.id ?? '');
  const { units } = useUtils();
  const { isAuthenticated } = useAccount();

  // Regions with a fixed currency (MX, US) win over the user's own currency setting.
  const fiatCurrency = (region ? getCurrencyForRegion(region) : null) ?? referenceCurrency ?? null;

  const { rate: referenceRate, fiatToSatoshi } = useExchangeRate(fiatCurrency ?? undefined);

  const [rawQuotes, setRawQuotes] = useState<NativeBuysQuote[]>([]);
  const [isLoadingQuote, setIsLoadingQuote] = useState(false);
  const [quoteError, setQuoteError] = useState(false);
  const [verificationRequiredByProvider, setVerificationRequiredByProvider] = useState<
    Record<string, boolean>
  >({});

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Monotonic id so overlapping fetches never apply stale amount/currency results,
  // and newer requests are never dropped while one is already in flight.
  const fetchRequestIdRef = useRef(0);

  const amount = Number.isFinite(fiatAmount) && fiatAmount > 0 ? fiatAmount : 0;

  const loginRequiredByProvider = useMemo(() => {
    const map: Record<string, boolean> = {};
    for (const handler of getAllProviderHandlers()) {
      map[handler.provider] = handler.requiresJan3Auth && !isAuthenticated;
    }
    return map;
  }, [isAuthenticated]);

  // Memoized: `activeQuote`'s identity drives the quote countdown effect.
  const quotes = useMemo(
    () =>
      sortQuotesByPayout(
        rawQuotes.map(q => (loginRequiredByProvider[q.provider] ? { ...q, ...HIDDEN_PRICE } : q)),
      ),
    [rawQuotes, loginRequiredByProvider],
  );

  const activeQuote = quotes[0] ?? null;

  const fetchQuote = useCallback(async () => {
    if (!fiatCurrency) return;

    const requestId = ++fetchRequestIdRef.current;
    const ctx: NativeBuysProviderContext = {
      region: region ?? null,
      fiatCurrency,
      fiatAmount: amount,
    };

    const isCurrent = () => requestId === fetchRequestIdRef.current;

    if (!region || !hasBackendQuotedProvider(ctx)) {
      // Nothing to ask the backend for, but providers with their own quote row still list.
      if (!isCurrent()) return;
      setRawQuotes(getSyntheticQuotes(ctx));
      setQuoteError(false);
      setIsLoadingQuote(false);
      return;
    }

    setIsLoadingQuote(true);
    try {
      const response = await nativeBuysService.getQuotes(fiatCurrency, amount, region);
      if (!isCurrent()) return;
      const supportedQuotes = response.quotes.filter(q => parseRampProvider(q.provider) !== null);
      if (!supportedQuotes.length) {
        setRawQuotes(getSyntheticQuotes(ctx));
        setQuoteError(true);
      } else {
        setRawQuotes([...supportedQuotes, ...getSyntheticQuotes(ctx)]);
        setQuoteError(false);
      }
    } catch (err) {
      if (!isCurrent()) return;
      logger.error(LOG_TAG, 'Failed to fetch quote', err);
      setRawQuotes(getSyntheticQuotes(ctx));
      setQuoteError(true);
    } finally {
      if (isCurrent()) {
        setIsLoadingQuote(false);
      }
    }
  }, [fiatCurrency, region, amount]);

  const {
    start: countdownStart,
    stop: countdownStop,
    secondsRemaining,
  } = useCountdown({
    onExpire: () => fetchQuote(),
  });

  useEffect(() => {
    if (activeQuote) countdownStart(QUOTE_EXPIRY_SECONDS);
    else countdownStop();
  }, [activeQuote, countdownStart, countdownStop]);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    setRawQuotes([]);
    setQuoteError(false);
    setIsLoadingQuote(false);

    if (!fiatCurrency || amount <= 0) return;

    setIsLoadingQuote(true);
    debounceRef.current = setTimeout(() => {
      void fetchQuote();
    }, QUOTE_DEBOUNCE_MS);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      // Invalidate in-flight results for the previous amount/currency (or on unmount).
      fetchRequestIdRef.current += 1;
    };
  }, [amount, fiatCurrency, fetchQuote]);

  // Keyed on the currency only: no check varies with the amount, so a per-keystroke rerun
  // would only spend network calls.
  useEffect(() => {
    if (!fiatCurrency) return;

    const ctx: NativeBuysProviderContext = {
      region: region ?? null,
      fiatCurrency,
      fiatAmount: amount,
    };
    // A provider's verification check runs against the user's JAN3 session.
    const handlers = getAvailableHandlers(ctx).filter(
      handler => !loginRequiredByProvider[handler.provider],
    );

    let cancelled = false;
    Promise.allSettled(handlers.map(handler => handler.isVerificationRequired(ctx))).then(
      results => {
        if (cancelled) return;
        const map: Record<string, boolean> = {};
        results.forEach((result, i) => {
          if (result.status === 'fulfilled') {
            map[handlers[i].provider] = result.value;
          } else {
            logger.warn(
              LOG_TAG,
              `Verification check failed for ${handlers[i].provider}`,
              result.reason,
            );
          }
        });
        setVerificationRequiredByProvider(map);
      },
    );

    return () => {
      cancelled = true;
    };
  }, [fiatCurrency, loginRequiredByProvider]);

  // The Home screen's reference rate stands in until a provider quotes a real payout.
  const referencePayoutAmount =
    fiatCurrency && referenceRate && amount > 0 ? fiatToSatoshi(amount) : null;

  const payoutBtc = activeQuote ? parseFloat(activeQuote.payout) : NaN;
  const isPayoutEstimate = !isFinite(payoutBtc) || payoutBtc <= 0;
  const payoutAmount = isPayoutEstimate
    ? referencePayoutAmount
    : units.convertToSmallestUnit(payoutBtc, BTC_ASSET, DisplayUnit.BTC);

  return {
    fiatCurrency,
    region: region ?? null,
    quotes,
    activeQuote,
    isLoadingQuote,
    quoteError,
    verificationRequiredByProvider,
    loginRequiredByProvider,
    secondsRemaining,
    payoutAmount,
  };
}
