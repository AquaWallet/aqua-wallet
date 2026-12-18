/**
 * Carries a discriminated union so a single context serves both flows:
 *   - `address` — opened from SendAssetScreen; result is a parsed address + asset
 *   - `seed`    — opened from RestoreWalletInputScreen; result is a 12-word BIP39 mnemonic
 *                 decoded from a CompactSeedQR
 * Producer (QrScannerScreen) calls `set(...)`; consumer reads `result` on focus, narrows on
 * `kind`, then calls `clear()`.
 */

import React, { createContext, useContext, useState, useCallback, useMemo } from 'react';
import type { AssetId } from '../services/wallet/types';

export type ScanResult =
  | { kind: 'address'; address: string; assetId: AssetId }
  | { kind: 'seed'; words: string[] };

interface ScanResultContextValue {
  result: ScanResult | null;
  set: (result: ScanResult | null) => void;
  clear: () => void;
}

const ScanResultContext = createContext<ScanResultContextValue | undefined>(undefined);

export const ScanResultProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [result, set] = useState<ScanResult | null>(null);
  const clear = useCallback(() => set(null), []);

  const value = useMemo(() => ({ result, set, clear }), [result, clear]);

  return <ScanResultContext.Provider value={value}>{children}</ScanResultContext.Provider>;
};

export const useScanResult = (): ScanResultContextValue => {
  const ctx = useContext(ScanResultContext);
  if (!ctx) throw new Error('useScanResult must be used within ScanResultProvider');
  return ctx;
};
