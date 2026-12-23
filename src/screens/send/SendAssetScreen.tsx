import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { View, StyleSheet } from 'react-native';
import { useFocusEffect, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { RootStackParamList } from '../../navigation/types';
import { useAquaTheme } from '../../theme/theme';
import { useAppNavigation, Routes } from '../../navigation';
import {
  Asset,
  AssetId,
  DisplayUnit,
  useUtils,
  useTranslation,
  CurrencyCode,
  ServiceType,
  useAddressValidator,
  useErrorMessage,
  useWallet,
  useAssetVisibility,
  buildLiquidSendAssetIds,
} from '../../services';
import type { ErrorSheetContent, LnurlPayParams } from '../../services';
import { useScanResult } from '../../contexts';
import { useBackToPreviousStep } from '../../hooks';
import {
  SendAssetAddressPage,
  NetworkSelectionPage,
  SendAssetAmountPage,
  SendAssetReviewPage,
  CrossChainSendReviewPage,
} from '.';
import type { LightningInvoiceData, ParsedAddress } from '../../services';
import { AquaTopAppBar, AquaModalSheet, AquaIcon } from '../../components';
import { logger } from '../../utils/logger';

const LOG_TAG = 'SendAssetScreen';

export enum SendFlowStep {
  ADDRESS = 'address',
  NETWORK = 'network',
  AMOUNT = 'amount',
  REVIEW = 'review',
}

/**
 * Drives the send flow as a local 4-step state machine (Address → Network → Amount →
 * Review) instead of separate routes. `routeAsset` (entry/fallback), `selectedAsset`
 * (shown & delivered — flips to L-BTC on Boltz-to-Boltz detection or alt-USDt/L-USDt
 * cross-chain) and `balanceAsset` (what's actually debited) diverge mid-flow.
 */
export const SendAssetScreen: React.FC = () => {
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.SEND_ASSET>>();
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const navigation = useAppNavigation();
  const { result: scanResult, clear: clearScanResult } = useScanResult();
  const { resolveLightningSend } = useAddressValidator();

  const { assetId, address: initialAddress, assetAutoDetected } = route.params;

  // Get asset from route params — memoized because Asset.fromId creates new objects
  const routeAsset = Asset.fromId(assetId);

  const { assets: walletAssets } = useWallet();
  const visibility = useAssetVisibility();
  const liquidAssetChoices = useMemo(
    () => (assetAutoDetected ? buildLiquidSendAssetIds(walletAssets, visibility) : []),
    [assetAutoDetected, walletAssets, visibility],
  );

  // assetPreferences loads asynchronously from SQLite, and the Address page captures
  // onContinue at mount for its debounced auto-advance — read through a ref so the
  // regionals enabled in Manage Assets aren't missed by the pre-load empty preferences.
  const liquidAssetChoicesRef = useRef(liquidAssetChoices);
  liquidAssetChoicesRef.current = liquidAssetChoices;

  // Cross-chain mode (L-USDt ⇄ alt-USDt via SideShift/Changelly). State, not a const,
  // because handleAddressContinue flips it either direction based on the entered address
  const [isCrossChainSend, setIsCrossChainSend] = useState(routeAsset.isAltUsdt());

  // The asset being delivered to the recipient. Declared here (ahead of the memos below)
  // so balanceAsset can read it — the delivery asset can diverge from routeAsset after
  // a flip. Also what the UI displays.
  const [selectedAsset, setSelectedAsset] = useState<Asset>(() => routeAsset);

  // Lightning mode follows the delivery asset — not the route — so compatible
  // inputs (BOLT11/LNURL on a BTC or L-BTC flow) switch the send to Lightning.
  const isLightningSend = selectedAsset.isLightning();

  // For Lightning, debit L-BTC (Lightning uses L-BTC via Boltz submarine swaps).
  // For cross-chain, debit L-USDt (user holds L-USDt, provider delivers alt-USDt).
  // Otherwise follow selectedAsset so alt-USDt → L-USDt flips are respected.
  const balanceAsset = useMemo(() => {
    if (isLightningSend) return Asset.fromId(AssetId.LBTC);
    if (isCrossChainSend) return Asset.fromId(AssetId.USDT_LIQUID);
    return selectedAsset;
  }, [isLightningSend, isCrossChainSend, selectedAsset]);

  const { displayUnit, currency } = useUtils();
  const { formatErrorSheet } = useErrorMessage();

  const [currentStep, setCurrentStep] = useState<SendFlowStep>(SendFlowStep.ADDRESS);
  const [address, setAddress] = useState(initialAddress || '');
  // The address page owns its input, so a rescan of an address cleared there would be a no-op;
  // remounting on every scan re-applies it.
  const [addressPageKey, setAddressPageKey] = useState(0);
  // Auto-advance past the Address page when the address was supplied externally
  // (route params from deep link / QR from Home, or scanResult context from in-flow QR).
  // Cleared in handleAddressContinue so back-navigation doesn't re-trigger the advance.
  const [autoAdvance, setAutoAdvance] = useState(Boolean(initialAddress));

  /** Amount in smallest unit (satoshis for BTC-like) */
  const [amount, setAmount] = useState<number>(0);
  /** Display unit used for input - passed to review page for consistent formatting */
  const [inputUnit, setInputUnit] = useState<DisplayUnit>(displayUnit);
  /** Currency used for input - passed to review page for consistent formatting */
  const [inputCurrency, setInputCurrency] = useState<CurrencyCode>(currency);
  const [isSendAll, setIsSendAll] = useState(false);
  const [ambiguousAssets, setAmbiguousAssets] = useState<AssetId[]>([]);
  const [lightningInvoiceData, setLightningInvoiceData] = useState<LightningInvoiceData | null>(
    null,
  );
  const [lnurlPayParams, setLnurlPayParams] = useState<LnurlPayParams | null>(null);
  /** True while the LNURL invoice is being fetched + checked for a Boltz routing hint */
  const [isResolvingLnurl, setIsResolvingLnurl] = useState(false);
  /**
   * Show the "Liquid to Liquid detected" chip on the review page — set when a
   * Lightning payment resolves to a Boltz-to-Boltz (Aqua → Aqua) swap.
   */
  const [showAquaToAquaChip, setShowAquaToAquaChip] = useState(false);
  /** Whether the amount was fixed by a BIP21 URI (read-only, skip amount page) */
  const [hasFixedBip21Amount, setHasFixedBip21Amount] = useState(false);
  const [selectedProvider, setSelectedProvider] = useState<ServiceType | undefined>(undefined);
  const [note, setNote] = useState<string | undefined>(undefined);

  const processingFnRef = useRef<(() => Promise<void>) | null>(null);
  const isExecutingRef = useRef(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [sendFailure, setSendFailure] = useState<ErrorSheetContent | null>(null);
  const clearSendFailure = useCallback(() => setSendFailure(null), []);

  // Guards for the async LNURL resolution: `isResolvingRef` blocks re-entry from a
  // fast double-tap (the `isResolving` button-disabled flag only lands next render);
  // `isMountedRef` gates the post-await error/loading-flag writes if the Send flow is
  // popped mid-resolve.
  const isResolvingRef = useRef(false);
  const isMountedRef = useRef(true);
  useEffect(() => {
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Address may be a raw BIP21 URI — the address page will parse it via parseInput
  useEffect(() => {
    if (initialAddress) {
      logger.log(LOG_TAG, `Address from params (${initialAddress.length} chars)`);
      setAddress(initialAddress);
    }
  }, [initialAddress]);

  // Address may be a raw BIP21 URI or Lightning invoice — the address page will parse it
  useFocusEffect(
    useCallback(() => {
      if (scanResult?.kind === 'address') {
        logger.log(LOG_TAG, `Address from scanner (${scanResult.address.length} chars)`);
        setAddress(scanResult.address);
        setAddressPageKey(key => key + 1);
        // Scanning signals user intent — auto-advance past Address once validation succeeds.
        setAutoAdvance(true);
        clearScanResult();
      }
    }, [scanResult, clearScanResult]),
  );

  const shouldIncludeNetworkPage = ambiguousAssets.length > 0;

  const isChoosingLiquidAsset =
    shouldIncludeNetworkPage && !Asset.fromId(ambiguousAssets[0]).isAltUsdt();

  // Skip amount page for Lightning invoices with embedded amount, fixed-amount LNURL, or BIP21 with amount
  const shouldIncludeAmountPage =
    !hasFixedBip21Amount &&
    !(isLightningSend && (lightningInvoiceData?.amount || lnurlPayParams?.isFixedAmount));

  const STEP_TITLES: Record<SendFlowStep, string> = {
    [SendFlowStep.ADDRESS]: routeAsset.isLightning() ? t('lightningInvoice') : t('send'),
    [SendFlowStep.NETWORK]: isChoosingLiquidAsset ? t('selectAsset') : t('selectNetwork'),
    [SendFlowStep.AMOUNT]: t('send'),
    [SendFlowStep.REVIEW]: t('confirmSend'),
  };
  const title = STEP_TITLES[currentStep];

  const handleBack = useCallback(() => {
    if (isProcessing) return;

    switch (currentStep) {
      case SendFlowStep.ADDRESS:
        navigation.goBack();
        break;
      case SendFlowStep.NETWORK:
        setCurrentStep(SendFlowStep.ADDRESS);
        break;
      case SendFlowStep.AMOUNT: {
        const target = shouldIncludeNetworkPage ? SendFlowStep.NETWORK : SendFlowStep.ADDRESS;
        setCurrentStep(target);
        break;
      }
      case SendFlowStep.REVIEW: {
        const target = shouldIncludeAmountPage
          ? SendFlowStep.AMOUNT
          : shouldIncludeNetworkPage
          ? SendFlowStep.NETWORK
          : SendFlowStep.ADDRESS;
        setCurrentStep(target);
        break;
      }
    }
  }, [currentStep, navigation, shouldIncludeNetworkPage, shouldIncludeAmountPage, isProcessing]);

  useBackToPreviousStep(currentStep !== SendFlowStep.ADDRESS, handleBack);

  /**
   * Apply a detected Boltz-to-Boltz (Aqua → Aqua) result to send state: switch the flow
   * to a direct Liquid (L-BTC) send instead of a submarine swap, and surface the
   * "Liquid to Liquid detected" tooltip. Shared by both detection entry
   * points — a pasted/scanned BOLT11 invoice (address page) and an LNURL/Lightning Address
   * invoice resolved during setup.
   */
  const applyAquaToAquaResult = useCallback((address: string, resolvedAmount?: number) => {
    setSelectedAsset(Asset.fromId(AssetId.LBTC));
    setAddress(address);
    if (resolvedAmount !== undefined) setAmount(resolvedAmount);
    // The direct send must pay the exact invoice amount — never a greedy sweep.
    setIsSendAll(false);
    setShowAquaToAquaChip(true);
  }, []);

  /**
   * Resolve an LNURL / Lightning Address to a BOLT11 invoice for `finalAmount` and detect
   * a Boltz routing hint (delegated to AddressValidatorService.resolveLightningSend). When
   * the recipient is another Aqua (Boltz) user, switch the flow to a direct Liquid send.
   *
   * Fetches an invoice purely for detection. The non-Boltz path re-fetches on the review
   * page so the user's LUD-12 comment is included, so this invoice is not reused. Returns
   * false (and surfaces an error) on failure so callers stay put.
   */
  const resolveLnurlAndDetectBoB = useCallback(
    async (params: LnurlPayParams, finalAmount: number): Promise<boolean> => {
      // Ignore re-entry while a resolution is already in flight (double-tap).
      if (isResolvingRef.current) return false;
      isResolvingRef.current = true;
      setIsResolvingLnurl(true);
      try {
        const resolution = await resolveLightningSend(params, finalAmount);
        if (resolution.isAquaToAquaSwap) {
          logger.log(LOG_TAG, 'LNURL invoice resolved to Boltz-to-Boltz — direct Liquid send');
          applyAquaToAquaResult(resolution.address!, resolution.amount ?? finalAmount);
          // Drop the lightning context so the review page renders as a plain Liquid send.
          setLnurlPayParams(null);
          setLightningInvoiceData(null);
        } else {
          // Non-Boltz: this invoice was fetched purely for detection and is discarded —
          // the review page re-fetches so the user's LUD-12 comment is included.
          logger.log(LOG_TAG, 'LNURL invoice is not Boltz-to-Boltz — discarding detection invoice');
        }
        return true;
      } catch (err) {
        logger.error(LOG_TAG, 'LNURL invoice resolution failed', err);
        if (isMountedRef.current) {
          setSendFailure(formatErrorSheet(err));
        }
        return false;
      } finally {
        isResolvingRef.current = false;
        if (isMountedRef.current) setIsResolvingLnurl(false);
      }
    },
    [resolveLightningSend, applyAquaToAquaResult, formatErrorSheet],
  );

  const handleAddressContinue = useCallback(
    async (
      inputAddress: string,
      fixedAmount?: number,
      lightningData?: LightningInvoiceData,
      lnurlParams?: LnurlPayParams,
      isAquaToAqua?: boolean,
      parsed?: ParsedAddress,
    ) => {
      // Consume the auto-advance flag: any further mounts of the Address page
      // (e.g. back-navigation from Amount/Review) must wait for a manual Next tap.
      setAutoAdvance(false);
      setAddress(inputAddress);

      // Reset BIP21 fixed amount flag — will be re-set below if applicable
      setHasFixedBip21Amount(false);

      // A new address invalidates a prior "Use All Funds" decision. Without this,
      // a fixed-amount path (BIP21) skips the amount page and a stale sweep flag
      // would greedily broadcast the full balance instead of the requested amount.
      setIsSendAll(false);

      // Adopt the validator's decision on every submit: parsed.assetId is the final
      // and ambiguousAssetIds lists the candidates for an ambiguous 0x address.
      // Re-deriving from the route keeps back-nav + re-edit clean.
      const nextAsset = parsed?.assetId ? Asset.fromId(parsed.assetId) : routeAsset;
      const offerLiquidChoice =
        nextAsset.isLBTC() && !parsed?.declaredAssetId && !isAquaToAqua && !lightningData;
      const ambiguous =
        parsed?.ambiguousAssetIds ?? (offerLiquidChoice ? liquidAssetChoicesRef.current : []);
      setSelectedAsset(nextAsset);
      setIsCrossChainSend(nextAsset.isAltUsdt());
      setAmbiguousAssets(ambiguous);
      if (ambiguous.length > 1) {
        logger.log(LOG_TAG, 'Address is asset-ambiguous', { candidates: ambiguous });
      }

      // Boltz-to-Boltz: address page detected a Boltz routing hint — treat as a direct
      // Liquid send and surface the "Liquid to Liquid detected" tooltip on the review page
      // (where the user lands for a pasted/scanned BOLT11 BoB invoice). The LNURL path sets
      // this later, after resolveLnurlAndDetectBoB resolves the invoice. The amount is set
      // below from fixedAmount (shared with the non-BoB fixed-amount path).
      const isBoB = !!isAquaToAqua;
      if (isBoB) {
        applyAquaToAquaResult(inputAddress);
      } else {
        setShowAquaToAquaChip(false);
      }

      setLightningInvoiceData(lightningData ?? null);

      setLnurlPayParams(lnurlParams ?? null);

      if (fixedAmount !== undefined && fixedAmount > 0) {
        // fixedAmount is already in satoshis (from Lightning invoice parsing)
        setAmount(fixedAmount);
      }

      // Determine next step. A lightning payload can only exist for a lightning
      // payment, so no route gate is needed (and switched flows must honor it too).
      const hasFixedLightningAmount = !!(lightningData?.amount || lnurlParams?.isFixedAmount);
      const hasFixedAmount =
        hasFixedLightningAmount || (fixedAmount !== undefined && fixedAmount > 0);
      const needsNetworkStep = ambiguous.length > 1;

      if (!hasFixedLightningAmount && fixedAmount !== undefined && fixedAmount > 0) {
        setHasFixedBip21Amount(true);
      }

      const nextStep = needsNetworkStep
        ? SendFlowStep.NETWORK
        : hasFixedAmount
        ? SendFlowStep.REVIEW
        : SendFlowStep.AMOUNT;

      // Fixed-amount LNURL skips the amount page — the amount is already known, so
      // resolve the invoice + detect Boltz-to-Boltz here before showing review.
      if (nextStep === SendFlowStep.REVIEW && !isBoB && lnurlParams?.isFixedAmount) {
        const ok = await resolveLnurlAndDetectBoB(lnurlParams, lnurlParams.minSendableSats);
        if (!ok) return; // stay on the address page; error modal shown
      }

      setCurrentStep(nextStep);
    },
    [routeAsset, applyAquaToAquaResult, resolveLnurlAndDetectBoB],
  );

  const handleNetworkSelected = useCallback(
    (networkAssetId: AssetId) => {
      logger.log(LOG_TAG, `Network selected: ${networkAssetId}`);
      setSelectedAsset(Asset.fromId(networkAssetId));
      setAmbiguousAssets([]);

      if (shouldIncludeAmountPage) {
        setCurrentStep(SendFlowStep.AMOUNT);
      } else {
        setCurrentStep(SendFlowStep.REVIEW);
      }
    },
    [shouldIncludeAmountPage],
  );

  const handleAmountContinue = useCallback(
    async (
      inputAmount: number,
      sendAll: boolean,
      unit: DisplayUnit,
      currencyCode: CurrencyCode,
      serviceType?: ServiceType,
    ) => {
      setAmount(inputAmount);
      setIsSendAll(sendAll);
      setInputUnit(unit);
      setInputCurrency(currencyCode);
      if (serviceType) {
        setSelectedProvider(serviceType);
      }

      // Lightning send via LNURL/Lightning Address: now that the amount is known,
      // fetch the invoice + detect Boltz-to-Boltz before showing the review page.
      if (isLightningSend && lnurlPayParams) {
        const ok = await resolveLnurlAndDetectBoB(lnurlPayParams, inputAmount);
        if (!ok) return; // stay on the amount page; error modal shown
      }

      setCurrentStep(SendFlowStep.REVIEW);
    },
    [isLightningSend, lnurlPayParams, resolveLnurlAndDetectBoB],
  );

  const handleScanPress = useCallback(() => {
    logger.log(LOG_TAG, 'Scan pressed - navigating to QR scanner');
    // Scan against the route asset — after a Lightning switch a rescan of a plain
    // BTC address must still validate (LIGHTNING is not compatible with BTC).
    navigation.navigate(Routes.QR_SCANNER, {
      assetId: routeAsset.id,
      source: 'send',
    });
  }, [navigation, routeAsset]);

  const handleStartProcessing = useCallback((executeFn: () => Promise<void>) => {
    processingFnRef.current = executeFn;
    setIsProcessing(true);
  }, []);

  useEffect(() => {
    if (!isProcessing || isExecutingRef.current) return;
    isExecutingRef.current = true;

    let cancelled = false;

    const execute = async () => {
      try {
        if (!processingFnRef.current) {
          throw new Error('No processing function provided');
        }
        await processingFnRef.current();
        // On success: the execute fn navigates to ASSET_SUCCESS
      } catch (error) {
        if (cancelled) return;

        logger.error(LOG_TAG, 'Send failed during processing:', error);

        isExecutingRef.current = false;
        setIsProcessing(false);
        setSendFailure(formatErrorSheet(error));
      }
    };

    execute();
    return () => {
      cancelled = true;
    };
  }, [isProcessing, formatErrorSheet]);

  const handleContactSupport = useCallback(() => {
    clearSendFailure();
    navigation.navigate(Routes.HELP_SUPPORT);
  }, [clearSendFailure, navigation]);

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}>
      <AquaTopAppBar showBackButton={true} title={title} onBackPressed={handleBack} />

      <View style={styles.content}>
        {currentStep === SendFlowStep.ADDRESS && (
          <SendAssetAddressPage
            key={addressPageKey}
            assetId={routeAsset.id}
            initialAddress={address}
            onContinue={handleAddressContinue}
            onScanPress={handleScanPress}
            autoAdvance={autoAdvance}
            isResolving={isResolvingLnurl}
          />
        )}

        {currentStep === SendFlowStep.NETWORK && (
          <NetworkSelectionPage
            ambiguousAssets={ambiguousAssets}
            onNetworkSelected={handleNetworkSelected}
          />
        )}

        {currentStep === SendFlowStep.AMOUNT && (
          <SendAssetAmountPage
            asset={balanceAsset}
            displayAsset={selectedAsset}
            address={address}
            onContinue={handleAmountContinue}
            isLightningSend={isLightningSend}
            isCrossChainSend={isCrossChainSend}
            deliverAsset={selectedAsset}
            lnurlPayParams={lnurlPayParams || undefined}
            isResolving={isResolvingLnurl}
          />
        )}

        {currentStep === SendFlowStep.REVIEW &&
          (isCrossChainSend ? (
            <CrossChainSendReviewPage
              deliverAsset={selectedAsset}
              amount={amount}
              recipientAddress={address}
              inputUnit={inputUnit}
              inputCurrency={inputCurrency}
              serviceType={selectedProvider}
              note={note}
              onAddNote={() =>
                navigation.navigate(Routes.ADD_NOTE, { initialNote: note, onSave: setNote })
              }
              onStartProcessing={handleStartProcessing}
              isProcessing={isProcessing}
              onGoBack={handleBack}
            />
          ) : (
            <SendAssetReviewPage
              asset={selectedAsset}
              amount={amount}
              inputUnit={inputUnit}
              inputCurrency={inputCurrency}
              recipientAddress={address}
              isSendAll={isSendAll}
              note={note}
              onAddNote={() =>
                navigation.navigate(Routes.ADD_NOTE, { initialNote: note, onSave: setNote })
              }
              isLightningSend={isLightningSend}
              lightningInvoiceData={lightningInvoiceData || undefined}
              lnurlPayParams={lnurlPayParams || undefined}
              showAquaToAquaChip={showAquaToAquaChip}
              onStartProcessing={handleStartProcessing}
              isProcessing={isProcessing}
            />
          ))}
      </View>

      <AquaModalSheet
        visible={sendFailure !== null}
        onClose={clearSendFailure}
        title={t('commonSendFailed')}
        message={sendFailure?.message ?? t('somethingWentWrongPeriod')}
        expandableDetails={sendFailure?.detail}
        primaryButtonText={t('tryAgain')}
        onPrimaryButtonPress={clearSendFailure}
        secondaryButtonText={t('commonContactSupport')}
        onSecondaryButtonPress={handleContactSupport}
        icon={<AquaIcon.warning color={theme.colors.textInverse} size={24} />}
        iconVariant="warning"
        isDismissible={false}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flex: 1,
  },
});
