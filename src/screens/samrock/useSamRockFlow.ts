import { useEffect, useRef, useState } from 'react';
import { BackHandler } from 'react-native';
import { useBlockNavigation, useLatestRef } from '../../hooks';
import { Routes, useAppNavigation } from '../../navigation';
import { useApp, useAuthGuard, useTranslation, useWalletSettings } from '../../services';
import type { StoredWallet } from '../../services';
import { SamRockError, useSamRock } from '../../services/samrock';
import type { SamRockOutcome, SamRockRequest, SamRockRetry } from '../../services/samrock';
import { logger } from '../../utils/logger';
import { useWalletSwitchPhase } from '../shared';

const LOG_TAG = 'SamRockFlow';

export type SamRockFlowPhase =
  | 'confirm'
  | 'chooser'
  | 'working'
  | 'success'
  | 'partial'
  | 'maybeComplete'
  | 'failed';

export type SamRockChooserVariant = 'default' | 'pending' | 'limit';

export interface SamRockChooser {
  variant: SamRockChooserVariant;
  existingWallet: StoredWallet;
}

export interface SamRockFailure {
  error: unknown;
  retry: SamRockRetry;
}

export interface SamRockWork {
  view: 'processing' | 'inline';
  step: 'wallet' | 'sending';
}

type SamRockTarget = { kind: 'new' } | { kind: 'existing'; walletId: string };

export interface UseSamRockFlowResult {
  phase: SamRockFlowPhase;
  work: SamRockWork;
  chooser: SamRockChooser | null;
  outcome: SamRockOutcome | null;
  failure: SamRockFailure | null;
  canSend: boolean;
  showStartBackup: boolean;
  send: () => void;
  chooseNewWallet: () => void;
  chooseExistingWallet: () => void;
  dismissChooser: () => void;
  tryAgain: () => void;
  scanAgain: () => void;
  gotIt: () => void;
  startBackup: () => void;
  contactSupport: () => void;
  exitFlow: () => void;
}

function selectChooser(
  wallets: StoredWallet[],
  currentWallet: StoredWallet | null,
  isWalletLimitReached: boolean,
): SamRockChooser | null {
  const pending = wallets.find(w => w.createdFor === 'samrock' && !w.samRockLinks?.length);
  const existingWallet = pending ?? currentWallet;
  if (!existingWallet) return null;
  if (isWalletLimitReached) return { variant: 'limit', existingWallet };
  return { variant: pending ? 'pending' : 'default', existingWallet };
}

// An OTP that is refused right after an attempt that got no answer most likely means the
// unanswered attempt went through: the server consumes the OTP only on a processed request.
function classifyFailure(
  error: unknown,
  hadAmbiguousAttempt: boolean,
): SamRockFailure | 'maybeComplete' {
  if (!(error instanceof SamRockError)) return { error, retry: 'inPlace' };
  const isDefinitive = error.reason === 'otpExpired' || error.reason === 'setupRejected';
  if (hadAmbiguousAttempt && isDefinitive) return 'maybeComplete';
  return { error, retry: error.retry };
}

export function useSamRockFlow(request: SamRockRequest): UseSamRockFlowResult {
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const app = useApp();
  const samRock = useSamRock();
  const { withAuth } = useAuthGuard();
  const { runSwitch, clearSwitchPhase } = useWalletSwitchPhase();
  const { isBackedUp } = useWalletSettings(app.currentWallet?.id ?? '');

  // withAuth can call back many renders after Send was pressed (CHECK_PIN sits in between).
  const appRef = useLatestRef(app);

  const [phase, setPhaseState] = useState<SamRockFlowPhase>('confirm');
  const phaseRef = useRef<SamRockFlowPhase>('confirm');
  const setPhase = (next: SamRockFlowPhase) => {
    phaseRef.current = next;
    setPhaseState(next);
  };

  const [needsResetOnExit, setNeedsResetOnExitState] = useState(false);
  const needsResetOnExitRef = useRef(false);
  const markNeedsResetOnExit = () => {
    needsResetOnExitRef.current = true;
    setNeedsResetOnExitState(true);
  };

  const [work, setWork] = useState<SamRockWork>({ view: 'inline', step: 'wallet' });
  const [chooser, setChooser] = useState<SamRockChooser | null>(null);
  const [outcome, setOutcome] = useState<SamRockOutcome | null>(null);
  const [failure, setFailure] = useState<SamRockFailure | null>(null);

  const isAuthInFlightRef = useRef(false);
  const targetRef = useRef<SamRockTarget | null>(null);
  const targetIdRef = useRef<string | null>(null);
  const createdWalletIdRef = useRef<string | null>(null);
  const isCreatedWalletMarkedRef = useRef(false);
  const attemptCountRef = useRef(0);
  const hadAmbiguousAttemptRef = useRef(false);
  const hasLeftRef = useRef(false);

  const allowExit = useBlockNavigation(phase === 'working' || needsResetOnExit);

  // goBack() from a screen carries no target, so a second call in the same frame pops the
  // route underneath as well. Every exit goes through this one-shot.
  const leave = (navigate: () => void) => {
    if (hasLeftRef.current) return;
    hasLeftRef.current = true;
    allowExit();
    navigate();
  };

  const resetToHome = () =>
    leave(() => navigation.reset({ index: 0, routes: [{ name: Routes.HOME }] }));

  const exitFlow = () => {
    if (phaseRef.current === 'working') return;
    if (needsResetOnExitRef.current) {
      resetToHome();
      return;
    }
    leave(() => navigation.goBack());
  };

  const ensureWallet = async (target: SamRockTarget): Promise<string> => {
    if (target.kind === 'existing') return target.walletId;
    if (createdWalletIdRef.current === null) {
      const name = appRef.current.generateUniqueWalletName(t('samRockWalletDefaultName'));
      const { walletId } = await appRef.current.createWallet(name);
      createdWalletIdRef.current = walletId;
    }
    const walletId = createdWalletIdRef.current;
    if (!isCreatedWalletMarkedRef.current) {
      await samRock.markCreatedForSamRock(walletId);
      isCreatedWalletMarkedRef.current = true;
    }
    return walletId;
  };

  const ensureConnected = async (walletId: string): Promise<void> => {
    if (samRock.isConnectedTo(walletId)) return;
    // switchWallet moves currentWallet before it connects and never rolls back, so the stack
    // under this screen is stale from the first moment of the switch, not from its success.
    markNeedsResetOnExit();
    try {
      await runSwitch(walletId);
    } finally {
      clearSwitchPhase();
    }
  };

  const proceed = async (target: SamRockTarget): Promise<void> => {
    if (phaseRef.current === 'working') return;
    attemptCountRef.current += 1;
    const view: SamRockWork['view'] =
      target.kind === 'new' && attemptCountRef.current === 1 ? 'processing' : 'inline';
    setWork({ view, step: 'wallet' });
    setPhase('working');
    logger.log(
      LOG_TAG,
      `Attempt ${attemptCountRef.current}: target=${target.kind} rails=${request.rails.join(',')}`,
    );

    try {
      const walletId = await ensureWallet(target);
      targetIdRef.current = walletId;
      await ensureConnected(walletId);

      setWork({ view, step: 'sending' });
      markNeedsResetOnExit();
      const result = await samRock.completeSetup(request, walletId);
      logger.log(LOG_TAG, `Setup outcome: ${result.kind}`);
      setOutcome(result);
      setPhase(result.kind);
    } catch (error) {
      const reason = error instanceof SamRockError ? error.reason : 'unexpected';
      logger.warn(LOG_TAG, `Attempt ${attemptCountRef.current} failed: ${reason}`);

      const classified = classifyFailure(error, hadAmbiguousAttemptRef.current);
      if (error instanceof SamRockError && error.reason === 'ambiguous') {
        hadAmbiguousAttemptRef.current = true;
      }
      if (classified === 'maybeComplete') {
        setPhase('maybeComplete');
        return;
      }
      setFailure(classified);
      setPhase('failed');
    }
  };

  const send = async (): Promise<void> => {
    if (phaseRef.current !== 'confirm' || isAuthInFlightRef.current) return;
    isAuthInFlightRef.current = true;
    try {
      // withAuth resolves right after it navigates to CHECK_PIN and has no cancel signal, so
      // the guard is released here and never from the callback.
      await withAuth(() => {
        if (phaseRef.current !== 'confirm') return;
        const { wallets, currentWallet, isWalletLimitReached } = appRef.current;
        const nextChooser = selectChooser(wallets, currentWallet, isWalletLimitReached);
        if (!nextChooser) return;
        setChooser(nextChooser);
        setPhase('chooser');
      });
    } catch {
      logger.warn(LOG_TAG, 'Authentication did not complete');
    } finally {
      isAuthInFlightRef.current = false;
    }
  };

  const chooseTarget = (target: SamRockTarget) => {
    if (phaseRef.current !== 'chooser') return;
    targetRef.current = target;
    proceed(target);
  };

  const chooseNewWallet = () => chooseTarget({ kind: 'new' });

  const chooseExistingWallet = () => {
    if (!chooser) return;
    chooseTarget({ kind: 'existing', walletId: chooser.existingWallet.id });
  };

  const dismissChooser = () => {
    if (phaseRef.current !== 'chooser') return;
    setPhase('confirm');
  };

  const tryAgain = () => {
    if (phaseRef.current !== 'failed' || !targetRef.current) return;
    proceed(targetRef.current);
  };

  const scanAgain = () => {
    if (phaseRef.current !== 'failed') return;
    leave(() =>
      navigation.reset({
        index: 1,
        routes: [{ name: Routes.HOME }, { name: Routes.BTCPAY_SERVER }],
      }),
    );
  };

  const startBackup = () =>
    leave(() =>
      navigation.reset({
        index: 1,
        routes: [
          { name: Routes.HOME },
          {
            name: Routes.WALLET_PHRASE_WARNING,
            params: { isOnboarding: true, walletId: targetIdRef.current ?? undefined },
          },
        ],
      }),
    );

  const contactSupport = () => navigation.navigate(Routes.HELP_SUPPORT);

  // useBlockNavigation swallows hardware back while it is armed, and a BackHandler listener
  // outlives focus, so back is decided here and handed on when another screen is on top.
  // Sheets are native Modals and receive back through their own onRequestClose.
  const handleHardwareBackRef = useLatestRef((): boolean => {
    if (!navigation.isFocused()) return false;
    if (phaseRef.current === 'confirm') exitFlow();
    return true;
  });

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () =>
      handleHardwareBackRef.current(),
    );
    return () => subscription.remove();
  }, [handleHardwareBackRef]);

  return {
    phase,
    work,
    chooser,
    outcome,
    failure,
    canSend: app.currentWallet !== null,
    showStartBackup: !isBackedUp,
    send,
    chooseNewWallet,
    chooseExistingWallet,
    dismissChooser,
    tryAgain,
    scanAgain,
    gotIt: resetToHome,
    startBackup,
    contactSupport,
    exitFlow,
  };
}
