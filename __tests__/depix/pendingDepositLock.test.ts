import type { EulenDeposit } from '../../src/services/depix/types';
import {
  getIsPendingDeposit,
  getLockedDeposit,
  lockPendingDeposit,
  pendingDepositEpoch,
  rememberCreatedDeposit,
  releaseUncreatedPendingDeposit,
  clearPendingDepositLock,
  resetPendingDepositLock,
  syncPendingDepositLock,
} from '../../src/services/depix/pendingDepositLock';

const WALLET = 'wallet-a';
const OTHER_WALLET = 'wallet-b';
const USER = 'jan3-user';
const OTHER_USER = 'jan3-other';

function deposit(
  partial: Pick<EulenDeposit, 'depositId' | 'status'> & Partial<EulenDeposit>,
): EulenDeposit {
  return {
    eulenDepositId: String(partial.depositId),
    amountBrlCents: 1000,
    depixAddress: 'lq1qqtest',
    created: '2026-11-27T18:00:00.000Z',
    modified: '2026-11-27T18:00:00.000Z',
    ...partial,
  };
}

describe('pending deposit lock', () => {
  beforeEach(() => {
    resetPendingDepositLock();
  });

  it('stays locked when a refresh that started before the tap finds no unpaid PIX', () => {
    const started = pendingDepositEpoch(WALLET);
    lockPendingDeposit(WALLET, USER);

    syncPendingDepositLock(
      WALLET,
      USER,
      [deposit({ depositId: 1, status: 'depix_sent' })],
      started,
    );

    expect(getIsPendingDeposit(WALLET, USER)).toBe(true);
    expect(getLockedDeposit(WALLET, USER)).toBeNull();
  });

  it('clears after a later refresh whose newest deposit is not an unpaid PIX', () => {
    lockPendingDeposit(WALLET, USER);
    const started = pendingDepositEpoch(WALLET);

    syncPendingDepositLock(WALLET, USER, [deposit({ depositId: 1, status: 'approved' })], started);

    expect(getIsPendingDeposit(WALLET, USER)).toBe(false);
  });

  it('adopts the newest unpaid deposit from a current refresh', () => {
    const started = pendingDepositEpoch(WALLET);

    syncPendingDepositLock(
      WALLET,
      USER,
      [
        deposit({ depositId: 8, status: 'pending', qrCopyPaste: 'pix-8' }),
        deposit({ depositId: 7, status: 'pending', qrCopyPaste: 'pix-7' }),
      ],
      started,
    );

    expect(getIsPendingDeposit(WALLET, USER)).toBe(true);
    expect(getLockedDeposit(WALLET, USER)).toEqual({
      depositId: 8,
      qrCopyPaste: 'pix-8',
      amountBrlCents: 1000,
    });
  });

  it('keeps a just-created deposit locked until that row shows up and leaves pending', () => {
    rememberCreatedDeposit(WALLET, USER, {
      depositId: 4,
      qrCopyPaste: 'pix-4',
      amountBrlCents: 2500,
    });
    const started = pendingDepositEpoch(WALLET);

    syncPendingDepositLock(
      WALLET,
      USER,
      [deposit({ depositId: 3, status: 'depix_sent' })],
      started,
    );
    expect(getIsPendingDeposit(WALLET, USER)).toBe(true);
    expect(getLockedDeposit(WALLET, USER)?.depositId).toBe(4);

    syncPendingDepositLock(
      WALLET,
      USER,
      [deposit({ depositId: 4, status: 'pending', qrCopyPaste: 'pix-4' })],
      started,
    );
    expect(getIsPendingDeposit(WALLET, USER)).toBe(true);

    syncPendingDepositLock(
      WALLET,
      USER,
      [deposit({ depositId: 4, status: 'depix_sent', qrCopyPaste: 'pix-4' })],
      pendingDepositEpoch(WALLET),
    );
    expect(getIsPendingDeposit(WALLET, USER)).toBe(false);
    expect(getLockedDeposit(WALLET, USER)).toBeNull();
  });

  it('clears when a refresh includes the created deposit after it left pending, even if that fetch started earlier', () => {
    const started = pendingDepositEpoch(WALLET);
    rememberCreatedDeposit(WALLET, USER, { depositId: 4, qrCopyPaste: 'pix-4' });

    syncPendingDepositLock(
      WALLET,
      USER,
      [deposit({ depositId: 4, status: 'depix_sent', qrCopyPaste: 'pix-4' })],
      started,
    );

    expect(getIsPendingDeposit(WALLET, USER)).toBe(false);
    expect(getLockedDeposit(WALLET, USER)).toBeNull();
  });

  it('does not let another wallet clear this lock', () => {
    rememberCreatedDeposit(WALLET, USER, { depositId: 4, qrCopyPaste: 'pix-4' });

    syncPendingDepositLock(
      OTHER_WALLET,
      USER,
      [deposit({ depositId: 4, status: 'depix_sent' })],
      pendingDepositEpoch(OTHER_WALLET),
    );

    expect(getIsPendingDeposit(WALLET, USER)).toBe(true);
    expect(getLockedDeposit(WALLET, USER)?.depositId).toBe(4);
    expect(getIsPendingDeposit(OTHER_WALLET, USER)).toBe(false);
  });

  it('does not drop a created deposit when the amount screen closes', () => {
    rememberCreatedDeposit(WALLET, USER, { depositId: 4, qrCopyPaste: 'pix-4' });
    releaseUncreatedPendingDeposit(WALLET, USER);
    expect(getIsPendingDeposit(WALLET, USER)).toBe(true);
    expect(getLockedDeposit(WALLET, USER)?.depositId).toBe(4);
  });

  it('drops only the deleted wallet lock', () => {
    rememberCreatedDeposit(WALLET, USER, { depositId: 4, qrCopyPaste: 'pix-4' });
    rememberCreatedDeposit(OTHER_WALLET, USER, { depositId: 5, qrCopyPaste: 'pix-5' });

    clearPendingDepositLock(WALLET);

    expect(getIsPendingDeposit(WALLET, USER)).toBe(false);
    expect(getLockedDeposit(WALLET, USER)).toBeNull();
    expect(getLockedDeposit(OTHER_WALLET, USER)?.depositId).toBe(5);
  });

  it('drops the lock when the amount screen closes before a deposit exists', () => {
    lockPendingDeposit(WALLET, USER);
    releaseUncreatedPendingDeposit(WALLET, USER);
    expect(getIsPendingDeposit(WALLET, USER)).toBe(false);
  });

  it('ignores a lock stored for another JAN3 account', () => {
    rememberCreatedDeposit(WALLET, OTHER_USER, { depositId: 4, qrCopyPaste: 'pix-4' });

    expect(getIsPendingDeposit(WALLET, USER)).toBe(false);
    expect(getLockedDeposit(WALLET, USER)).toBeNull();
    expect(getLockedDeposit(WALLET, OTHER_USER)?.depositId).toBe(4);

    syncPendingDepositLock(
      WALLET,
      USER,
      [deposit({ depositId: 4, status: 'depix_sent' })],
      pendingDepositEpoch(WALLET),
    );
    expect(getLockedDeposit(WALLET, OTHER_USER)?.depositId).toBe(4);
  });
});
