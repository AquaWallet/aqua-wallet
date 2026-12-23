import React, { useState, useCallback, useEffect, useRef, useReducer } from 'react';
import {
  View,
  StyleSheet,
  Pressable,
  KeyboardAvoidingView,
  Platform,
  Keyboard,
  ScrollView,
  type HostInstance,
  type ScrollViewInstance,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Clipboard from '@react-native-clipboard/clipboard';
import { useAquaTheme } from '../../theme/theme';
import {
  AquaText,
  AquaButton,
  AquaTextField,
  ColoredTextType,
  AquaChipLabel,
  ScanIcon,
  PasteIcon,
  useAquaToast,
  useAquaTopAppBarHeight,
} from '../../components';
import { AquaAddressTypography } from '../../theme/typography';
import {
  AssetId,
  Asset,
  useSendAddressValidation,
  useUtils,
  useTranslation,
  isValidLightningAddressFormat,
  isValidLNURL,
  isPartialLightningAddress,
} from '../../services';
import type {
  ParsedAddress,
  LnurlPayParams,
  LightningInvoiceData,
  ValidationResult,
} from '../../services';
import { logger } from '../../utils/logger';
import { useDebouncedTimer } from '../../hooks';
import {
  reduceSendAddressError,
  initialSendAddressErrorState,
  isSendAddressErrorVisible,
} from './sendAddressErrorPolicy';

const LOG_TAG = 'SendAssetAddressPage';

const PASTED_TOAST_GAP_ABOVE_NEXT = 24;
const IDLE_COMMIT_MS = 1500;

export interface SendAssetAddressPageProps {
  assetId: AssetId;
  initialAddress?: string;
  onContinue: (
    address: string,
    amount?: number,
    lightningData?: LightningInvoiceData,
    lnurlPayParams?: LnurlPayParams,
    isAquaToAqua?: boolean,
    /** Full parse result — carries the validator-resolved assetId/ambiguousAssetIds. */
    parsedAddress?: ParsedAddress,
  ) => void;
  onScanPress: () => void;
  /**
   * When true, `onContinue` fires automatically as soon as the address passes validation
   * (skips the manual Next tap). Used for deep links and QR scanner results where the user
   * has already expressed intent by scanning/clicking. Parent must reset this to false
   * after it fires, typically inside the onContinue handler — otherwise a back-navigation
   * to this page would re-trigger the auto-advance.
   */
  autoAdvance?: boolean;
  /**
   * True while the parent resolves a fixed-amount LNURL invoice after Continue (the
   * fixed-amount path skips the amount page and resolves here).
   */
  isResolving?: boolean;
}

export const SendAssetAddressPage: React.FC<SendAssetAddressPageProps> = ({
  assetId,
  initialAddress,
  onContinue,
  onScanPress,
  autoAdvance = false,
  isResolving = false,
}) => {
  const { theme } = useAquaTheme();
  const { validateAddress, getLightningSendLimits } = useSendAddressValidation(assetId);
  const { format } = useUtils();
  const { t } = useTranslation();
  const { showToast, dismissToast } = useAquaToast();
  const topAppBarHeight = useAquaTopAppBarHeight();
  const safeAreaInsets = useSafeAreaInsets();
  const asset = Asset.fromId(assetId);
  const [address, setAddress] = useState(initialAddress || '');
  const [errorState, dispatchError] = useReducer(
    reduceSendAddressError,
    initialSendAddressErrorState,
  );
  const [isValidating, setIsValidating] = useState(false);
  const [lightningData, setLightningData] = useState<LightningInvoiceData | null>(null);
  const [lnurlPayParams, setLnurlPayParams] = useState<LnurlPayParams | null>(null);
  const [expiryWarning, setExpiryWarning] = useState<string | null>(null);
  const [parsedAddress, setParsedAddress] = useState<ParsedAddress | undefined>(undefined);
  const seqRef = useRef(0);
  const validationTimer = useDebouncedTimer();
  const idleCommitTimer = useDebouncedTimer();
  const scrollViewRef = useRef<ScrollViewInstance>(null);
  const nextButtonRef = useRef<HostInstance>(null);

  const errorVisible = isSendAddressErrorVisible(errorState);

  const isLightning = asset.isLightning();

  // Keep a ref to the latest validateAddress to avoid stale closures in debounce timers
  const validateAddressRef = useRef(validateAddress);
  validateAddressRef.current = validateAddress;

  // Payloads only; pass/fail goes through the reducer so a negative result never surfaces mid-typing.
  const applyValidationPayloads = useCallback((result: ValidationResult) => {
    setIsValidating(false);
    setLightningData(result.lightningData ?? null);
    setLnurlPayParams(result.lnurlPayParams ?? null);
    setExpiryWarning(result.expiryWarning ?? null);
    setParsedAddress(result.parsedAddress);
  }, []);

  /**
   * Compute the outgoing address/amount/lightning data from a ValidationResult + raw input
   * and fire onContinue. Shared by the manual Next tap and the auto-advance path so both
   * paths derive identical params (and neither relies on setState having flushed).
   */
  const emitContinue = useCallback(
    (result: ValidationResult, addr: string) => {
      Keyboard.dismiss();
      const fixedAmount =
        result.lightningData?.amount ??
        (result.lnurlPayParams?.isFixedAmount
          ? result.lnurlPayParams.minSendableSats
          : undefined) ??
        result.parsedAddress?.amount;
      const resolvedAddress = result.parsedAddress?.address ?? addr;
      onContinue(
        resolvedAddress,
        fixedAmount,
        result.lightningData,
        result.lnurlPayParams,
        result.parsedAddress?.isAquaToAquaSwap,
        result.parsedAddress,
      );
    },
    [onContinue],
  );

  const handleAddressChange = useCallback(
    // commit=true (paste / scan / deep link) surfaces the error once validated; keystrokes hide it.
    (newAddress: string, commit = false) => {
      setAddress(newAddress);
      setExpiryWarning(null);
      setLightningData(null);
      setLnurlPayParams(null);
      setParsedAddress(undefined);

      const seq = ++seqRef.current;
      dispatchError({ type: 'change', committed: commit, seq });

      validationTimer.cancel();
      idleCommitTimer.cancel();

      if (newAddress.trim().length === 0) {
        setIsValidating(false);
        return;
      }

      const trimmed = newAddress.trim();

      // For lightning addresses / LNURL: don't validate until it looks complete
      // (has domain with TLD, e.g. "user@domain.com") — avoids errors while typing.
      // Applies on every route: compatible flows (BTC, L-BTC) auto-switch to Lightning.
      if (isPartialLightningAddress(trimmed)) {
        setIsValidating(false);
        return;
      }

      // Longer debounce for LNURL / lightning addresses — validation does a network
      // resolve on any route (compatible flows auto-switch to Lightning).
      const needsNetwork = isValidLightningAddressFormat(trimmed) || isValidLNURL(trimmed);
      const debounceMs = needsNetwork ? 600 : 300;

      if (needsNetwork && !commit) {
        idleCommitTimer.schedule(() => dispatchError({ type: 'commit' }), IDLE_COMMIT_MS);
      }

      setIsValidating(true);

      validationTimer.schedule(async () => {
        const result = await validateAddressRef.current(newAddress);

        dispatchError({
          type: 'validated',
          seq,
          valid: result.isValid,
          error: result.isValid ? null : result.error ?? null,
        });

        // Superseded by a newer value — don't clobber its pending UI state.
        if (seqRef.current !== seq) return;

        applyValidationPayloads(result);

        // Committed values show the parsed address, not the raw BIP21 URI.
        if (commit && result.isValid && result.parsedAddress?.address) {
          setAddress(result.parsedAddress.address);
        }

        if (autoAdvance && result.isValid) {
          emitContinue(result, newAddress);
        }
      }, debounceMs);
    },
    [applyValidationPayloads, autoAdvance, emitContinue, validationTimer, idleCommitTimer],
  );

  const handlePaste = useCallback(async () => {
    try {
      const clipboardContent = await Clipboard.getString();
      if (clipboardContent && clipboardContent.trim().length > 0) {
        logger.log(LOG_TAG, 'Pasting from clipboard');
        handleAddressChange(clipboardContent.trim(), true);
      }
    } catch (err) {
      logger.error(LOG_TAG, 'Failed to read clipboard', err);
    }
  }, [handleAddressChange]);

  const handleContinue = useCallback(() => {
    if (errorState.valid && !isValidating) {
      emitContinue(
        {
          isValid: true,
          lightningData: lightningData ?? undefined,
          lnurlPayParams: lnurlPayParams ?? undefined,
          parsedAddress,
        },
        address,
      );
    }
  }, [
    address,
    errorState.valid,
    isValidating,
    lightningData,
    lnurlPayParams,
    parsedAddress,
    emitContinue,
  ]);

  const handleBlur = useCallback(() => {
    dispatchError({ type: 'commit' });
  }, []);

  // Gate on confirmed validity, not "no error": a partial "user@" clears the error but isn't valid.
  const isContinueEnabled = errorState.valid && !isValidating && !isResolving;

  // What the send will accept (swap limits ∩ LNURL range), not the recipient's raw range,
  // whose 1-sat LUD-06 floor sits below the swap minimum.
  const lnurlSendRange = lnurlPayParams ? getLightningSendLimits(lnurlPayParams) : null;

  // Android hides the keyboard (back / gesture) without blurring the field.
  useEffect(() => {
    const subscription = Keyboard.addListener('keyboardDidHide', handleBlur);
    return () => subscription.remove();
  }, [handleBlur]);

  useEffect(() => {
    return () => {
      // Drops in-flight validations, so an unmounted page never calls onContinue.
      seqRef.current++;
    };
  }, []);

  // Validate initialAddress on mount AND when it changes (e.g., from QR scanner returning)
  // No !== address guard: must also fire on mount when address is pre-filled from navigation.replace
  // (useState(initialAddress) sets address = initialAddress, but validation hasn't run yet)
  useEffect(() => {
    if (initialAddress) {
      // External complete value (QR / deep link) — surface errors.
      handleAddressChange(initialAddress, true);
    }
    // handleAddressChange excluded: we only want to re-fire when initialAddress
    // changes (e.g., QR scanner return), not when the callback identity changes.
  }, [initialAddress]);

  useEffect(() => {
    let cancelled = false;
    let pastedToastId: string | null = null;
    // Any manual input during the async clipboard read bumps seqRef; bail so we never
    // overwrite what the user typed meanwhile.
    const startSeq = seqRef.current;
    const superseded = () => cancelled || seqRef.current !== startSeq;

    const checkAndAutoPaste = async () => {
      if (address.length > 0) {
        return;
      }

      try {
        const clipboardContent = await Clipboard.getString();
        if (superseded()) return;

        if (!clipboardContent || clipboardContent.trim().length === 0) {
          logger.log(LOG_TAG, 'Clipboard is empty, skipping auto-paste');
          return;
        }

        const trimmedContent = clipboardContent.trim();

        const validationResult = await validateAddress(trimmedContent, {
          skipMoneybadger: true,
        });
        if (superseded()) return;

        if (validationResult.isValid) {
          logger.log(LOG_TAG, 'Auto-pasting valid address from clipboard');
          // Set address + apply result directly — avoids re-triggering debounced validation
          const seq = ++seqRef.current;
          setAddress(validationResult.parsedAddress?.address ?? trimmedContent);
          dispatchError({ type: 'change', committed: false, seq });
          dispatchError({ type: 'validated', seq, valid: true, error: null });
          applyValidationPayloads(validationResult);
          showPastedToast();
        } else {
          logger.log(LOG_TAG, 'Clipboard content is not a valid address');
        }
      } catch (err) {
        logger.error(LOG_TAG, 'Failed to check clipboard for auto-paste', err);
      }
    };

    const showPastedToast = () => {
      const scrollView = scrollViewRef.current;
      const nextButton = nextButtonRef.current;
      if (!scrollView || !nextButton) {
        pastedToastId = showToast(t('pastedFromClipboard'), { force: true });
        return;
      }
      // Measure above safe-area padding, which may apply after the toast appears.
      scrollView.measureInWindow((_x, scrollViewY, _width, scrollViewHeight) => {
        nextButton.measureInWindow((_nextX, nextButtonY) => {
          if (cancelled) return;
          pastedToastId = showToast(t('pastedFromClipboard'), {
            force: true,
            bottomOffset:
              scrollViewY +
              scrollViewHeight -
              nextButtonY +
              safeAreaInsets.bottom +
              PASTED_TOAST_GAP_ABOVE_NEXT,
          });
        });
      });
    };

    checkAndAutoPaste();
    return () => {
      cancelled = true;
      if (pastedToastId) dismissToast(pastedToastId);
    };
  }, []);

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <KeyboardAvoidingView
        style={styles.keyboardAvoid}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={topAppBarHeight}
      >
        <ScrollView
          ref={scrollViewRef}
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.content}>
            <AquaTextField
              label={isLightning ? t('lightningInvoice') : t('recipientAddress')}
              value={address}
              onChangeText={handleAddressChange}
              onBlur={handleBlur}
              // 0 → parent sees each keystroke at once, so the error hides immediately on edit.
              debounceTime={0}
              showClearInputButton={true}
              multiline={true}
              minLines={1}
              growToContent
              returnKeyType="done"
              error={errorVisible}
              assistiveText={errorVisible ? errorState.error ?? undefined : undefined}
              trailingIcon={<ScanIcon size={18} color={theme.colors.textPrimary} />}
              onTrailingTap={onScanPress}
              inputStyle={AquaAddressTypography.body2}
              coloredTextType={ColoredTextType.COLORED_INTEGERS}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="off"
            />

            {expiryWarning && (
              <AquaChipLabel
                message={expiryWarning}
                variant="warning"
                style={styles.expiryWarning}
              />
            )}

            {lightningData?.amount && (
              <View
                style={[styles.invoiceInfo, { backgroundColor: theme.colors.surfaceSecondary }]}
              >
                <AquaText.caption2SemiBold
                  text={t('sendAddressLightningAmount', {
                    amount: format.crypto(lightningData.amount, asset, undefined, {
                      withTicker: true,
                    }),
                  })}
                  style={{ color: theme.colors.textPrimary }}
                />
              </View>
            )}

            {lnurlPayParams && lnurlSendRange && !lightningData && (
              <View
                style={[styles.invoiceInfo, { backgroundColor: theme.colors.surfaceSecondary }]}
              >
                {lnurlPayParams.isFixedAmount ? (
                  <AquaText.caption2SemiBold
                    text={t('sendAddressLnurlFixedAmount', {
                      amount: format.crypto(lnurlPayParams.minSendableSats, asset, undefined, {
                        withTicker: true,
                      }),
                    })}
                    style={{ color: theme.colors.textPrimary }}
                  />
                ) : (
                  <AquaText.caption2
                    text={t('sendAddressLnurlAmountRange', {
                      min: format.crypto(lnurlSendRange.minSats, asset, undefined, {
                        withTicker: true,
                      }),
                      max: format.crypto(lnurlSendRange.maxSats, asset, undefined, {
                        withTicker: true,
                      }),
                    })}
                    style={{ color: theme.colors.textSecondary }}
                  />
                )}
              </View>
            )}

            <View style={styles.spacer} />

            <View ref={nextButtonRef} collapsable={false}>
              <AquaButton.primary
                text={t('next')}
                onPress={handleContinue}
                disabled={!isContinueEnabled}
                isLoading={isResolving}
              />
            </View>

            <View style={[styles.bottomActions, { backgroundColor: theme.colors.glassBackground }]}>
              <BottomActionButton icon="scan" label={t('scan')} onPress={onScanPress} />
              <BottomActionButton icon="paste" label={t('paste')} onPress={handlePaste} />
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

type IconType = 'scan' | 'paste';

const ICON_SIZE = 24;

const IconComponents = {
  scan: ScanIcon,
  paste: PasteIcon,
} as const;

interface BottomActionButtonProps {
  icon: IconType;
  label: string;
  onPress: () => void;
}

const BottomActionButton: React.FC<BottomActionButtonProps> = ({ icon, label, onPress }) => {
  const { theme } = useAquaTheme();
  const IconComponent = IconComponents[icon];
  return (
    <Pressable
      style={({ pressed }) => [styles.actionButton, pressed && styles.actionButtonPressed]}
      onPress={onPress}
    >
      <IconComponent size={ICON_SIZE} color={theme.colors.textPrimary} />
      <View style={styles.iconLabelGap} />
      <AquaText.caption2SemiBold text={label} style={{ color: theme.colors.textPrimary }} />
    </Pressable>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  keyboardAvoid: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
  content: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 16,
  },
  spacer: {
    flex: 1,
  },
  bottomActions: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 24,
    paddingHorizontal: 24,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
  },
  actionButton: {
    flex: 1,
    paddingVertical: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },
  expiryWarning: {
    marginTop: 8,
  },
  invoiceInfo: {
    marginTop: 12,
    padding: 12,
    borderRadius: 8,
  },
  iconLabelGap: {
    height: 4,
  },
  actionButtonPressed: {
    opacity: 0.7,
  },
});
