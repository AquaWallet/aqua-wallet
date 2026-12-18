import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

interface AppLock {
  isLocked: boolean;
  setLocked: (locked: boolean) => void;
}

const AppLockContext = createContext<AppLock | undefined>(undefined);

// The lock cover lives inside LockedWalletModal, which is a sibling of the navigator, so the
// state is published here rather than read from a hook the screens could call twice.
export const AppLockProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isLocked, setLocked] = useState(false);
  const value = useMemo(() => ({ isLocked, setLocked }), [isLocked]);

  return <AppLockContext.Provider value={value}>{children}</AppLockContext.Provider>;
};

function useAppLock(): AppLock {
  const lock = useContext(AppLockContext);
  if (lock === undefined) {
    throw new Error('AppLockContext is only available inside AppLockProvider');
  }
  return lock;
}

/**
 * Called by whoever owns the cover; every other consumer reads `useIsAppLocked`. Silent without a
 * provider, so the cover component stays renderable on its own (its unit test does exactly that).
 */
export const useReportAppLock = (isLocked: boolean): void => {
  const setLocked = useContext(AppLockContext)?.setLocked;

  useEffect(() => setLocked?.(isLocked), [isLocked, setLocked]);
};

export const useIsAppLocked = (): boolean => useAppLock().isLocked;
