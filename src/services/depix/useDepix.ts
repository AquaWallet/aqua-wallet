import { useState, useCallback, useRef, useEffect } from 'react';
import { useApp } from '../useApp';
import { useAccount } from '../account/useAccount';
import { depixService } from './DepixService';
import { isEulenError, isMissingEulenProfile } from './eulenError';
import {
  clearIdentityConflict,
  clearKycSession,
  readDepositQuote,
  readIdentityConflict,
  readKycSession,
  saveDepositQuote,
  writeIdentityConflict,
  writeKycSession,
  type EulenKycSessionRecord,
  type StoredDepixQuote,
} from './eulenLocalState';
import type {
  EulenDeposit,
  EulenDepositResponse,
  EulenDepositStatusResponse,
  EulenFeeCalculation,
  EulenKycConfirmResponse,
  EulenKycSessionRequest,
  EulenKycSessionResponse,
  EulenUserInfo,
} from './types';
import { isDepositPendingUserAction } from './types';
import {
  getIsPendingDeposit,
  getLockedDeposit,
  lockPendingDeposit,
  pendingDepositEpoch,
  rememberCreatedDeposit,
  releaseUncreatedPendingDeposit,
  subscribePendingDepositLock,
  syncPendingDepositLock,
  type LockedDeposit,
} from './pendingDepositLock';
import { logger } from '../../utils/logger';

const LOG_TAG = 'useDepix';

function lockSnapshot(
  walletId: string | null,
  jan3UserId: string | null,
): {
  isPendingDeposit: boolean;
  lockedDeposit: LockedDeposit | null;
} {
  if (!walletId || !jan3UserId) return { isPendingDeposit: false, lockedDeposit: null };
  return {
    isPendingDeposit: getIsPendingDeposit(walletId, jan3UserId),
    lockedDeposit: getLockedDeposit(walletId, jan3UserId),
  };
}

export type EulenAccountState =
  | { status: 'loading' }
  | { status: 'verified'; limits: EulenUserInfo }
  | { status: 'unverified' }
  | { status: 'unavailable'; error: Error };

export type EulenAccountStatus = 'verified' | 'unverified' | 'unavailable';

export interface StoredKyc {
  conflict: boolean;
  session: EulenKycSessionRecord | null;
}

export interface UseDepixResult {
  deposits: EulenDeposit[];
  isLoadingDeposits: boolean;
  depositError: Error | null;
  /** First unpaid QR already in this screen's list. */
  pendingDeposit: EulenDeposit | null;
  /** True from the Get DePix tap until a later refresh shows the newest deposit is not unpaid. */
  isPendingDeposit: boolean;
  lockedDeposit: LockedDeposit | null;
  beginPendingDeposit: () => void;
  rememberCreatedDeposit: (deposit: LockedDeposit) => void;
  releaseUncreatedPendingDeposit: () => void;
  account: EulenAccountState;
  identityConflict: boolean;
  refreshAccount: () => Promise<EulenAccountStatus>;
  refreshDeposits: () => Promise<void>;
  submitDeposit: (
    amountBrlCents: number,
    liquidDepixAddress: string,
  ) => Promise<EulenDepositResponse>;
  calculateFee: (
    params: { grossAmountBrlCents: number } | { netAmountBrlCents: number },
  ) => Promise<EulenFeeCalculation>;
  rememberQuote: (quote: Omit<StoredDepixQuote, 'savedAt'>) => Promise<void>;
  /** Newest unpaid deposit, after a create that may have landed despite a dropped response. */
  recoverPendingDeposit: () => Promise<EulenDeposit | null>;
  createKycSession: (req: EulenKycSessionRequest) => Promise<EulenKycSessionResponse>;
  confirmKyc: (sessionId: string) => Promise<EulenKycConfirmResponse>;
  getDeposit: (depositId: number) => Promise<EulenDeposit | null>;
  getDepositStatus: (depositId: number) => Promise<EulenDepositStatusResponse>;
  readQuote: (depositId: number) => Promise<StoredDepixQuote | null>;
  loadStoredKyc: () => Promise<StoredKyc>;
  saveKycSession: (
    session: Omit<EulenKycSessionRecord, 'jan3UserId'>,
  ) => Promise<EulenKycSessionRecord>;
  clearStoredKyc: () => Promise<void>;
  markIdentityConflict: () => Promise<void>;
}

export function useDepix(): UseDepixResult {
  const { currentWallet } = useApp();
  const { profile } = useAccount();
  const [deposits, setDeposits] = useState<EulenDeposit[]>([]);
  const [isLoadingDeposits, setIsLoadingDeposits] = useState(false);
  const [depositError, setDepositError] = useState<Error | null>(null);
  const [account, setAccount] = useState<EulenAccountState>({ status: 'loading' });
  const [identityConflict, setIdentityConflict] = useState(false);
  const walletIdRef = useRef<string | null>(null);
  const userIdRef = useRef<string | null>(null);
  const walletId = currentWallet?.id ?? null;
  const jan3UserId = profile?.id ?? null;
  walletIdRef.current = walletId;
  userIdRef.current = jan3UserId;
  const seenWalletId = useRef(walletId);
  const [pendingLock, setPendingLock] = useState(() => lockSnapshot(walletId, jan3UserId));
  if (seenWalletId.current !== walletId) {
    seenWalletId.current = walletId;
    setPendingLock(lockSnapshot(walletId, jan3UserId));
    setDeposits([]);
    setDepositError(null);
  }
  const cancelledRef = useRef(false);

  useEffect(() => {
    cancelledRef.current = false;
    return () => {
      cancelledRef.current = true;
    };
  }, []);

  useEffect(() => {
    setPendingLock(lockSnapshot(walletId, jan3UserId));
  }, [walletId, jan3UserId]);

  useEffect(
    () =>
      subscribePendingDepositLock(() => {
        setPendingLock(lockSnapshot(walletIdRef.current, userIdRef.current));
      }),
    [],
  );

  const scope = useCallback((): { walletId: string; jan3UserId: string } | null => {
    const id = walletIdRef.current;
    const userId = userIdRef.current;
    if (!id || !userId) return null;
    return { walletId: id, jan3UserId: userId };
  }, []);

  const refreshDeposits = useCallback(async () => {
    const requestedWalletId = walletIdRef.current;
    const requestedUserId = userIdRef.current;
    const fetchedAtEpoch = requestedWalletId ? pendingDepositEpoch(requestedWalletId) : 0;
    setIsLoadingDeposits(true);
    setDepositError(null);
    try {
      const data = await depixService.getDeposits();
      if (
        requestedWalletId &&
        requestedUserId &&
        walletIdRef.current === requestedWalletId &&
        userIdRef.current === requestedUserId
      ) {
        syncPendingDepositLock(requestedWalletId, requestedUserId, data, fetchedAtEpoch);
      }
      if (!cancelledRef.current && walletIdRef.current === requestedWalletId) setDeposits(data);
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to load deposits', error);
      if (!cancelledRef.current)
        setDepositError(error instanceof Error ? error : new Error(String(error)));
    } finally {
      if (!cancelledRef.current) setIsLoadingDeposits(false);
    }
  }, []);

  const refreshAccount = useCallback(async (): Promise<EulenAccountStatus> => {
    const currentWalletId = walletIdRef.current;
    const currentUserId = userIdRef.current;
    try {
      const limits = await depixService.getUserInfo();
      if (currentWalletId && currentUserId) {
        if (await readKycSession(currentWalletId, currentUserId)) {
          await clearKycSession(currentWalletId, currentUserId);
        }
        if (await readIdentityConflict(currentWalletId, currentUserId)) {
          await clearIdentityConflict(currentWalletId, currentUserId);
        }
      }
      if (!cancelledRef.current) {
        setAccount({ status: 'verified', limits });
        setIdentityConflict(false);
      }
      return 'verified';
    } catch (error) {
      if (isMissingEulenProfile(error)) {
        if (
          currentWalletId &&
          currentUserId &&
          isEulenError(error, 'EULEN_PROFILE_NOT_FOUND') &&
          (await readIdentityConflict(currentWalletId, currentUserId))
        ) {
          await clearIdentityConflict(currentWalletId, currentUserId);
        }
        const conflict =
          currentWalletId && currentUserId
            ? await readIdentityConflict(currentWalletId, currentUserId)
            : false;
        if (!cancelledRef.current) {
          setAccount({ status: 'unverified' });
          setIdentityConflict(conflict);
        }
        return 'unverified';
      }
      logger.error(LOG_TAG, 'Failed to load Eulen account', error);
      if (!cancelledRef.current) {
        setAccount({
          status: 'unavailable',
          error: error instanceof Error ? error : new Error(String(error)),
        });
      }
      return 'unavailable';
    }
  }, []);

  const submitDeposit = useCallback(
    async (amountBrlCents: number, liquidDepixAddress: string): Promise<EulenDepositResponse> => {
      return depixService.createDeposit({ amountBrlCents, liquidDepixAddress });
    },
    [],
  );

  const calculateFee = useCallback(
    async (
      params: { grossAmountBrlCents: number } | { netAmountBrlCents: number },
    ): Promise<EulenFeeCalculation> => {
      return depixService.calculateFee(params);
    },
    [],
  );

  const rememberQuote = useCallback(
    async (quote: Omit<StoredDepixQuote, 'savedAt'>) => {
      const current = scope();
      if (!current) return;
      await saveDepositQuote(current.walletId, current.jan3UserId, {
        ...quote,
        savedAt: new Date().toISOString(),
      });
    },
    [scope],
  );

  const recoverPendingDeposit = useCallback(async (): Promise<EulenDeposit | null> => {
    const requestedWalletId = walletIdRef.current;
    const requestedUserId = userIdRef.current;
    const data = await depixService.getDeposits();
    if (!cancelledRef.current && walletIdRef.current === requestedWalletId) setDeposits(data);
    const pending =
      data.find(deposit => isDepositPendingUserAction(deposit.status) && deposit.qrCopyPaste) ??
      null;
    if (pending && requestedWalletId && requestedUserId) {
      rememberCreatedDeposit(requestedWalletId, requestedUserId, {
        depositId: pending.depositId,
        qrCopyPaste: pending.qrCopyPaste,
        amountBrlCents: pending.amountBrlCents,
      });
    }
    return pending;
  }, []);

  const createKycSession = useCallback(
    (req: EulenKycSessionRequest) => depixService.createKycSession(req),
    [],
  );

  const confirmKyc = useCallback((sessionId: string) => depixService.confirmKyc(sessionId), []);

  const getDeposit = useCallback((depositId: number) => depixService.getDeposit(depositId), []);

  const getDepositStatus = useCallback(
    (depositId: number) => depixService.getDepositStatus(depositId),
    [],
  );

  const readQuote = useCallback(
    async (depositId: number) => {
      const current = scope();
      if (!current) return null;
      return readDepositQuote(current.walletId, current.jan3UserId, depositId);
    },
    [scope],
  );

  const loadStoredKyc = useCallback(async (): Promise<StoredKyc> => {
    const current = scope();
    if (!current) return { conflict: false, session: null };
    if (await readIdentityConflict(current.walletId, current.jan3UserId)) {
      return { conflict: true, session: null };
    }
    const session = await readKycSession(current.walletId, current.jan3UserId);
    return { conflict: false, session };
  }, [scope]);

  const saveKycSession = useCallback(
    async (session: Omit<EulenKycSessionRecord, 'jan3UserId'>): Promise<EulenKycSessionRecord> => {
      const current = scope();
      if (!current) throw new Error('Not signed in');
      const stored: EulenKycSessionRecord = { ...session, jan3UserId: current.jan3UserId };
      await writeKycSession(current.walletId, stored);
      return stored;
    },
    [scope],
  );

  const clearStoredKyc = useCallback(async () => {
    const current = scope();
    if (!current) return;
    await clearKycSession(current.walletId, current.jan3UserId);
  }, [scope]);

  const markIdentityConflict = useCallback(async () => {
    const current = scope();
    if (!current) return;
    await writeIdentityConflict(current.walletId, current.jan3UserId);
  }, [scope]);

  const pendingDeposit = deposits.find(d => isDepositPendingUserAction(d.status)) ?? null;

  const beginPendingDeposit = useCallback(() => {
    const current = scope();
    if (current) lockPendingDeposit(current.walletId, current.jan3UserId);
  }, [scope]);

  const rememberCreated = useCallback(
    (deposit: LockedDeposit) => {
      const current = scope();
      if (current) rememberCreatedDeposit(current.walletId, current.jan3UserId, deposit);
    },
    [scope],
  );

  const releaseUncreated = useCallback(() => {
    const current = scope();
    if (current) releaseUncreatedPendingDeposit(current.walletId, current.jan3UserId);
  }, [scope]);

  return {
    deposits,
    isLoadingDeposits,
    depositError,
    pendingDeposit,
    isPendingDeposit: pendingLock.isPendingDeposit,
    lockedDeposit: pendingLock.lockedDeposit,
    beginPendingDeposit,
    rememberCreatedDeposit: rememberCreated,
    releaseUncreatedPendingDeposit: releaseUncreated,
    account,
    identityConflict,
    refreshAccount,
    refreshDeposits,
    submitDeposit,
    calculateFee,
    rememberQuote,
    recoverPendingDeposit,
    createKycSession,
    confirmKyc,
    getDeposit,
    getDepositStatus,
    readQuote,
    loadStoredKyc,
    saveKycSession,
    clearStoredKyc,
    markIdentityConflict,
  };
}
