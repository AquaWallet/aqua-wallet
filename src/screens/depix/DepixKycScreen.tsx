import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AquaButton, AquaText, AquaTopAppBar } from '../../components';
import { AquaNumpad } from '../../components/send/AquaNumpad';
import type { NumpadKey } from '../../types/numpad';
import { useAquaTheme } from '../../theme/theme';
import { useLaunchUrl } from '../../hooks';
import { useAppNavigation } from '../../navigation';
import {
  applyFiatNumpadKey,
  getCurrencyFormat,
  useApp,
  useAmountValidation,
  useErrorMessage,
  useTranslation,
  useUtils,
  useWallet,
} from '../../services';
import { AssetId } from '../../services/wallet/types';
import { useDepix } from '../../services/depix';
import { isAnkaraConfidentialLiquidAddress } from '../../services/depix/confidentialAddress';
import { isEulenError } from '../../services/depix/eulenError';
import type { EulenKycSessionRecord } from '../../services/depix/eulenLocalState';
import {
  canStartAnotherKycSession,
  kycPollIntervalMs,
  pollRetryDelayMs,
} from '../../services/depix/kycPolicy';
import { isNoviuzVerificationUrl } from '../../services/depix/verificationUrl';
import {
  DEFAULT_KYC_PIX_CENTS,
  MAX_KYC_PIX_CENTS,
  type EulenKycConfirmResponse,
  type EulenKycSessionStatus,
} from '../../services/depix/types';
import { CurrencyCode } from '../../services/utils/types';
import { logger, urlOriginForLog } from '../../utils/logger';

const LOG_TAG = 'DepixKycScreen';
const MAX_DECIMAL_PLACES = 2;
const KYC_POLL_RETRY_MS = 20_000;
// Survives a dev remount, so one launch id cannot open the browser twice.
const launchedVerificationIds = new Set<number>();
let nextVerificationLaunchId = 0;

type Phase = 'loading' | 'loadFailed' | 'edit' | 'submitting' | 'waiting' | 'conflict';

export const DepixKycScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const { formatError } = useErrorMessage();
  const { format, parse } = useUtils();
  const { getReceiveAddress } = useWallet();
  const {
    createKycSession,
    confirmKyc,
    loadStoredKyc,
    saveKycSession,
    clearStoredKyc,
    markIdentityConflict,
  } = useDepix();
  const { currentWallet } = useApp();
  const walletId = currentWallet?.id;

  const [rawAmount, setRawAmount] = useState(String(DEFAULT_KYC_PIX_CENTS / 100));
  const [address, setAddress] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [session, setSession] = useState<EulenKycSessionRecord | null>(null);
  const [sessionStatus, setSessionStatus] = useState<EulenKycSessionStatus>('created');
  const [notice, setNotice] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [verificationLaunch, setVerificationLaunch] = useState<{ url: string; id: number } | null>(
    null,
  );
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const sessionRequestRef = useRef(false);
  const mountedRef = useRef(true);
  const openVerificationPage = useLaunchUrl(verificationLaunch?.url);
  const fiatTarget = useMemo(() => ({ kind: 'fiat' as const, currency: CurrencyCode.BRL }), []);
  const amountMajor = parse.rawFiat(rawAmount);
  const amountValidation = useAmountValidation({
    amount: amountMajor,
    min: 0.01,
    max: MAX_KYC_PIX_CENTS / 100,
    target: fiatTarget,
  });

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!verificationLaunch || launchedVerificationIds.has(verificationLaunch.id)) return;
    launchedVerificationIds.add(verificationLaunch.id);
    openVerificationPage();
  }, [openVerificationPage, verificationLaunch]);

  useEffect(() => {
    let cancelled = false;
    getReceiveAddress(AssetId.DEPIX)
      .then(result => {
        if (!cancelled) setAddress(result?.address ?? null);
      })
      .catch(error => logger.error(LOG_TAG, 'Failed to get DePix address', error));
    return () => {
      cancelled = true;
    };
  }, [getReceiveAddress]);

  useEffect(() => {
    if (!walletId) return;
    let cancelled = false;
    setPhase('loading');
    setNotice(null);
    void (async () => {
      try {
        const stored = await loadStoredKyc();
        if (cancelled) return;
        if (stored.conflict) {
          setPhase('conflict');
          return;
        }
        if (stored.session) {
          setSession(stored.session);
          setSessionStatus('created');
          setPhase('waiting');
          return;
        }
        setPhase('edit');
      } catch (error) {
        if (cancelled) return;
        logger.error(LOG_TAG, 'Failed to load KYC session', error);
        setNotice(formatError(error));
        setPhase('loadFailed');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [formatError, loadStoredKyc, loadAttempt, walletId]);

  const cents = Math.round(amountMajor * 100);
  const amountOk = amountValidation.isValid;
  const addressReady = address !== null && isAnkaraConfidentialLiquidAddress(address);

  const finishVerified = useCallback(
    async (isActive: () => boolean = () => mountedRef.current) => {
      await clearStoredKyc();
      if (isActive()) navigation.goBack();
    },
    [clearStoredKyc, navigation],
  );

  const queueVerificationPage = useCallback((url: string): boolean => {
    if (!isNoviuzVerificationUrl(url)) {
      logger.error(LOG_TAG, `Refusing verification URL from ${urlOriginForLog(url)}`);
      return false;
    }
    const id = ++nextVerificationLaunchId;
    setVerificationLaunch({ url, id });
    return true;
  }, []);

  const applyConfirm = useCallback(
    async (
      result: EulenKycConfirmResponse,
      createdAt: string,
      isActive: () => boolean,
    ): Promise<number | null> => {
      if (!isActive()) return null;
      setNotice(null);
      setSessionStatus(result.sessionStatus);
      if (result.sessionStatus === 'approved' && result.euid) {
        await finishVerified(isActive);
        return null;
      }
      if (!isActive()) return null;
      if (result.sessionStatus === 'approved') {
        setNotice(t('depixErrorMissingEuid'));
        return 60_000;
      }
      if (result.sessionStatus === 'identity_conflict') {
        await markIdentityConflict();
        if (!isActive()) return null;
        setNotice(null);
        setPhase('conflict');
        return null;
      }
      if (canStartAnotherKycSession(result.sessionStatus, createdAt, Date.now())) {
        await clearStoredKyc();
        if (!isActive()) return null;
        setSession(null);
        setNotice(
          result.sessionStatus === 'expired' ? t('depixKycExpiredFinal') : t('depixKycRejected'),
        );
        setPhase('edit');
        return null;
      }
      return kycPollIntervalMs(result.sessionStatus, createdAt, Date.now());
    },
    [clearStoredKyc, finishVerified, markIdentityConflict, t],
  );

  useEffect(() => {
    if (phase !== 'waiting' || !session) return;
    let cancelled = false;
    let inFlight = false;
    let runAgain = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const schedule = (delayMs: number) => {
      if (cancelled) return;
      timer = setTimeout(() => void pull(), delayMs);
    };

    const pull = async () => {
      if (cancelled) return;
      if (inFlight) {
        runAgain = true;
        return;
      }
      inFlight = true;
      runAgain = false;
      if (timer) clearTimeout(timer);
      const current = sessionRef.current;
      try {
        if (!current) return;
        const result = await confirmKyc(current.sessionId);
        if (cancelled) return;
        const delay = await applyConfirm(result, current.createdAt, () => !cancelled);
        if (!cancelled && delay !== null) schedule(delay);
      } catch (error) {
        if (cancelled) return;
        if (isEulenError(error, 'EULEN_KYC_EUID_ALREADY_BOUND')) {
          await markIdentityConflict();
          if (cancelled) return;
          setNotice(null);
          setPhase('conflict');
          return;
        }
        if (
          isEulenError(error, 'EULEN_KYC_EUID_MISMATCH') ||
          isEulenError(error, 'EULEN_KYC_ALREADY_VERIFIED')
        ) {
          await finishVerified(() => !cancelled);
          return;
        }
        if (isEulenError(error, 'EULEN_KYC_SESSION_NOT_FOUND')) {
          await clearStoredKyc();
          if (cancelled) return;
          setSession(null);
          setNotice(formatError(error));
          setPhase('edit');
          return;
        }
        setNotice(formatError(error));
        const delay = pollRetryDelayMs(error, KYC_POLL_RETRY_MS);
        if (delay !== null) schedule(delay);
      } finally {
        inFlight = false;
        if (runAgain && !cancelled) {
          runAgain = false;
          void pull();
        }
      }
    };

    void pull();
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active' || cancelled) return;
      if (inFlight) {
        runAgain = true;
        return;
      }
      if (timer) clearTimeout(timer);
      void pull();
    });

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      subscription.remove();
    };
  }, [
    applyConfirm,
    clearStoredKyc,
    confirmKyc,
    finishVerified,
    formatError,
    markIdentityConflict,
    phase,
    session?.sessionId,
  ]);

  const handleNumpadKey = useCallback((key: NumpadKey) => {
    setRawAmount(prev => applyFiatNumpadKey(prev, key, MAX_DECIMAL_PLACES));
  }, []);

  const handleStart = useCallback(async () => {
    if (sessionRequestRef.current) return;
    if (!walletId || !address || !addressReady || !amountOk) return;
    sessionRequestRef.current = true;
    setPhase('submitting');
    setNotice(null);
    try {
      const response = await createKycSession({
        verificationMethods: ['pix'],
        amountBrlCents: cents,
        destinationWallet: address,
      });
      const existing = sessionRef.current;
      const sameSession = existing?.sessionId === response.sessionId;
      const stored = await saveKycSession({
        sessionId: response.sessionId,
        amountBrlCents: cents,
        destinationWallet: address,
        verificationMethods: ['pix'],
        createdAt: sameSession ? existing.createdAt : new Date().toISOString(),
      });
      if (!mountedRef.current) return;
      setSession(stored);
      setSessionStatus('created');
      setPhase('waiting');
      if (!queueVerificationPage(response.verificationUrl))
        setNotice(t('depixErrorKycUnavailable'));
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to create KYC session', error);
      if (!mountedRef.current) return;
      if (isEulenError(error, 'EULEN_KYC_ALREADY_VERIFIED')) {
        await finishVerified();
        return;
      }
      if (isEulenError(error, 'EULEN_KYC_EUID_ALREADY_BOUND')) {
        await markIdentityConflict();
        if (!mountedRef.current) return;
        setNotice(null);
        setPhase('conflict');
        return;
      }
      setNotice(formatError(error));
      setPhase('edit');
    } finally {
      sessionRequestRef.current = false;
    }
  }, [
    address,
    addressReady,
    amountOk,
    cents,
    createKycSession,
    finishVerified,
    formatError,
    markIdentityConflict,
    queueVerificationPage,
    saveKycSession,
    t,
    walletId,
  ]);

  const handleOpenAgain = useCallback(async () => {
    if (sessionRequestRef.current || sessionStatus !== 'created') return;
    const current = sessionRef.current;
    if (!current) return;
    sessionRequestRef.current = true;
    setNotice(null);
    try {
      const response = await createKycSession({
        verificationMethods: ['pix'],
        amountBrlCents: current.amountBrlCents,
        destinationWallet: current.destinationWallet,
      });
      if (response.sessionId !== current.sessionId) {
        const stored = await saveKycSession({
          ...current,
          sessionId: response.sessionId,
          createdAt: new Date().toISOString(),
        });
        if (!mountedRef.current) return;
        setSession(stored);
      } else if (!mountedRef.current) {
        return;
      }
      if (!queueVerificationPage(response.verificationUrl))
        setNotice(t('depixErrorKycUnavailable'));
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to reopen verification', error);
      if (!mountedRef.current) return;
      if (isEulenError(error, 'EULEN_KYC_ALREADY_VERIFIED')) {
        await finishVerified();
        return;
      }
      setNotice(formatError(error));
    } finally {
      sessionRequestRef.current = false;
    }
  }, [
    createKycSession,
    finishVerified,
    formatError,
    queueVerificationPage,
    saveKycSession,
    sessionStatus,
    t,
  ]);

  const shownCents = session && phase === 'waiting' ? session.amountBrlCents : cents;
  const statusCopy =
    phase === 'conflict'
      ? t('depixKycIdentityConflict')
      : phase === 'waiting' && sessionStatus === 'under_review'
      ? t('depixKycUnderReview')
      : phase === 'waiting' && sessionStatus === 'expired'
      ? t('depixKycExpiredWindow')
      : phase === 'waiting'
      ? t('depixKycWaiting')
      : t('depixKycInstruction');
  const amountBound = amountValidation.balanceOverride;

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['bottom']}
    >
      <AquaTopAppBar
        title={t('depixKycTitle')}
        showBackButton
        onBackPressed={() => navigation.goBack()}
      />
      <View style={styles.content}>
        <AquaText.body1
          text={notice ?? statusCopy}
          textAlign="center"
          color={notice ? theme.colors.accentDanger : theme.colors.textSecondary}
        />
        <AquaText.h3SemiBold
          text={format.fiat(shownCents / 100, CurrencyCode.BRL)}
          textAlign="center"
          color={theme.colors.textPrimary}
        />
        {phase === 'edit' && (
          <AquaText.caption1
            text={t('depixKycAmountHint', {
              amount: format.fiat(DEFAULT_KYC_PIX_CENTS / 100, CurrencyCode.BRL),
            })}
            textAlign="center"
            color={theme.colors.textTertiary}
          />
        )}
        {phase === 'edit' && amountBound && (
          <AquaText.caption1
            text={amountBound}
            textAlign="center"
            color={theme.colors.accentDanger}
          />
        )}
        {address !== null && !addressReady && phase !== 'conflict' && (
          <AquaText.caption1
            text={t('depixInvalidLiquidAddress')}
            textAlign="center"
            color={theme.colors.accentDanger}
          />
        )}
        {phase === 'edit' && (
          <View style={styles.numpad}>
            <AquaNumpad
              onKeyPress={handleNumpadKey}
              decimalAllowed={!rawAmount.includes('.')}
              decimalSeparator={getCurrencyFormat(CurrencyCode.BRL).decimalSeparator}
            />
          </View>
        )}
      </View>
      <View style={styles.buttonContainer}>
        {phase === 'waiting' && sessionStatus === 'created' && (
          <AquaButton.primary text={t('depixKycOpenAgain')} onPress={handleOpenAgain} />
        )}
        {phase === 'loadFailed' && (
          <AquaButton.primary
            text={t('depixCheckAgain')}
            onPress={() => setLoadAttempt(attempt => attempt + 1)}
          />
        )}
        {(phase === 'edit' || phase === 'submitting') && (
          <AquaButton.primary
            text={t('depixKycStart')}
            onPress={handleStart}
            disabled={!addressReady || !amountOk || !walletId}
            isLoading={phase === 'submitting'}
          />
        )}
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 24,
    gap: 16,
  },
  numpad: {
    marginTop: 'auto',
    paddingBottom: 8,
  },
  buttonContainer: {
    paddingHorizontal: 16,
    paddingBottom: 16,
    paddingTop: 8,
  },
});
