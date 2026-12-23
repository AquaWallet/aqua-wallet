import { ObservableManager } from '../../utils/observable';
import { isDepositPendingUserAction } from './types';
import type { EulenDeposit } from './types';

const LOG_TAG = 'PendingDepositLock';

/**
 * Shared across screens, one slot per wallet and JAN3 account. Each `useDepix()`
 * keeps its own deposit list, so the list screen can still be showing "Get DePix"
 * after a create. The lock flips on the tap and clears when a refresh that started
 * after that tap shows the newest deposit is not an unpaid PIX. A refresh already
 * in flight, or one that does not yet contain the deposit we just created, cannot
 * clear it. A refresh that does contain that deposit and shows it left `pending`
 * clears it, even if the request started earlier. A slot stored for another JAN3
 * user is ignored.
 */
export interface LockedDeposit {
  depositId: number;
  qrCopyPaste?: string;
  amountBrlCents?: number;
}

interface Slot {
  jan3UserId: string;
  isPendingDeposit: boolean;
  lockedDeposit: LockedDeposit | null;
  epoch: number;
}

const slots = new Map<string, Slot>();
const changes = new ObservableManager<undefined>(LOG_TAG);

function read(walletId: string): Slot {
  return (
    slots.get(walletId) ?? {
      jan3UserId: '',
      isPendingDeposit: false,
      lockedDeposit: null,
      epoch: 0,
    }
  );
}

function write(walletId: string, slot: Slot): void {
  slots.set(walletId, slot);
}

function emit(): void {
  changes.notify(undefined);
}

function isOtherAccount(slot: Slot, jan3UserId: string): boolean {
  return slot.jan3UserId !== '' && slot.jan3UserId !== jan3UserId;
}

export function pendingDepositEpoch(walletId: string): number {
  return read(walletId).epoch;
}

export function getIsPendingDeposit(walletId: string, jan3UserId: string): boolean {
  const slot = read(walletId);
  if (slot.jan3UserId !== jan3UserId) return false;
  return slot.isPendingDeposit;
}

export function getLockedDeposit(walletId: string, jan3UserId: string): LockedDeposit | null {
  const slot = read(walletId);
  if (slot.jan3UserId !== jan3UserId) return null;
  return slot.lockedDeposit;
}

export function subscribePendingDepositLock(listener: () => void): () => void {
  return changes.subscribe(() => listener());
}

export function lockPendingDeposit(walletId: string, jan3UserId: string): void {
  const current = read(walletId);
  write(walletId, {
    jan3UserId,
    epoch: current.epoch + 1,
    isPendingDeposit: true,
    lockedDeposit: null,
  });
  emit();
}

export function rememberCreatedDeposit(
  walletId: string,
  jan3UserId: string,
  deposit: LockedDeposit,
): void {
  const current = read(walletId);
  write(walletId, {
    jan3UserId,
    epoch: current.epoch + 1,
    isPendingDeposit: true,
    lockedDeposit: deposit,
  });
  emit();
}

/** The amount screen was left without a create. A deposit id already stored stays locked. */
export function releaseUncreatedPendingDeposit(walletId: string, jan3UserId: string): void {
  const current = read(walletId);
  if (isOtherAccount(current, jan3UserId)) return;
  if (current.lockedDeposit || !current.isPendingDeposit) return;
  write(walletId, { ...current, epoch: current.epoch + 1, isPendingDeposit: false });
  emit();
}

export function syncPendingDepositLock(
  walletId: string,
  jan3UserId: string,
  deposits: EulenDeposit[],
  fetchedAtEpoch: number,
): void {
  const current = read(walletId);
  if (isOtherAccount(current, jan3UserId)) return;

  const created = current.lockedDeposit
    ? deposits.find(deposit => deposit.depositId === current.lockedDeposit?.depositId)
    : undefined;

  // The create landed, but this list was taken before that row existed.
  if (current.lockedDeposit && !created) return;

  if (created && isDepositPendingUserAction(created.status)) return;

  // This list includes the deposit we created and it is no longer an unpaid PIX.
  if (created) {
    write(walletId, {
      jan3UserId,
      epoch: current.epoch,
      isPendingDeposit: false,
      lockedDeposit: null,
    });
    emit();
    return;
  }

  // This list was requested before the latest tap or create.
  if (fetchedAtEpoch !== current.epoch) return;

  const latest = deposits[0];
  if (latest && isDepositPendingUserAction(latest.status)) {
    const next: LockedDeposit = {
      depositId: latest.depositId,
      qrCopyPaste: latest.qrCopyPaste,
      amountBrlCents: latest.amountBrlCents,
    };
    const changed =
      !current.isPendingDeposit ||
      current.lockedDeposit?.depositId !== next.depositId ||
      current.lockedDeposit.qrCopyPaste !== next.qrCopyPaste;
    write(walletId, {
      jan3UserId,
      epoch: current.epoch,
      isPendingDeposit: true,
      lockedDeposit: next,
    });
    if (changed) emit();
    return;
  }

  if (!current.isPendingDeposit && !current.lockedDeposit) return;
  write(walletId, {
    jan3UserId,
    epoch: current.epoch,
    isPendingDeposit: false,
    lockedDeposit: null,
  });
  emit();
}

/** Wallet delete. A re-restored seed reuses the id and must not keep this PIX. */
export function clearPendingDepositLock(walletId: string): void {
  if (!slots.delete(walletId)) return;
  emit();
}

export function resetPendingDepositLock(): void {
  slots.clear();
  changes.clearListeners();
}
