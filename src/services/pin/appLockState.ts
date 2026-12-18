import { ObservableManager } from '../../utils/observable';

const LOG_TAG = 'AppLockState';

// The lock lives in useAutoLock (React); this mirrors it for services that must wait for unlock.
class AppLockState {
  private locked = false;
  private readonly observable = new ObservableManager<boolean>(LOG_TAG);

  isLocked(): boolean {
    return this.locked;
  }

  setLocked(locked: boolean): void {
    if (this.locked === locked) return;
    this.locked = locked;
    this.observable.notify(locked);
  }

  subscribe(observer: (locked: boolean) => void): () => void {
    return this.observable.subscribe(observer);
  }
}

export const appLockState = new AppLockState();
