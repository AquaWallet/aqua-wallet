import React, { createContext, useCallback, useContext, useMemo, useRef } from 'react';

import { zeroChipKey, type ChipKey } from '../services/pokerchip/chipKey';

interface SweepKeyContextValue {
  /** Zeroes any key already held before holding this one. */
  put: (key: ChipKey) => void;
  /** Reads the key and drops it in one step, so it cannot be consumed twice. */
  take: () => ChipKey | undefined;
  has: () => boolean;
  /** Zeroes and drops whatever is held. */
  clear: () => void;
}

const SweepKeyContext = createContext<SweepKeyContextValue | undefined>(undefined);

/**
 * Holds a chip's private key between the scanner and the sweep, in memory only. Separate from
 * ScanResultContext on purpose: the send flow reads that one and nothing clears it on unmount, so
 * a key left there would outlive the sweep.
 */
export const SweepKeyProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const held = useRef<ChipKey | undefined>(undefined);

  const put = useCallback((key: ChipKey) => {
    zeroChipKey(held.current);
    held.current = key;
  }, []);

  const take = useCallback(() => {
    const key = held.current;
    held.current = undefined;
    return key;
  }, []);

  const has = useCallback(() => held.current !== undefined, []);

  const clear = useCallback(() => {
    zeroChipKey(held.current);
    held.current = undefined;
  }, []);

  const value = useMemo(() => ({ put, take, has, clear }), [put, take, has, clear]);

  return <SweepKeyContext.Provider value={value}>{children}</SweepKeyContext.Provider>;
};

export const useSweepKey = (): SweepKeyContextValue => {
  const context = useContext(SweepKeyContext);
  if (!context) {
    throw new Error('useSweepKey must be used within a SweepKeyProvider');
  }
  return context;
};
