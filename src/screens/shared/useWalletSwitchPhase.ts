import type { ParseKeys } from 'i18next';
import { useCallback, useState } from 'react';
import { NetworkReconnectPhase, useApp } from '../../services';

export const NETWORK_RECONNECT_PHASE_LABEL_KEYS: Record<NetworkReconnectPhase, ParseKeys> = {
  [NetworkReconnectPhase.disconnecting]: 'electrumServerDisconnecting',
  [NetworkReconnectPhase.connectingNetworks]: 'electrumServerConnectingNetworks',
  [NetworkReconnectPhase.verifyingElectrum]: 'electrumServerVerifying',
  [NetworkReconnectPhase.syncingWallet]: 'electrumServerSyncingWallet',
  [NetworkReconnectPhase.finalizing]: 'electrumServerFinalizing',
};

/**
 * Tracks appService.switchWallet reconnect phases.
 * On success the phase intentionally stays set — the processing screen must keep
 * covering the caller until navigation replaces it; clearSwitchPhase on failure.
 */
export function useWalletSwitchPhase() {
  const { switchWallet } = useApp();
  const [switchPhase, setSwitchPhase] = useState<NetworkReconnectPhase | null>(null);

  const runSwitch = useCallback(
    async (walletId: string) => {
      setSwitchPhase(NetworkReconnectPhase.disconnecting);
      await switchWallet(walletId, { onPhase: setSwitchPhase });
    },
    [switchWallet],
  );

  const clearSwitchPhase = useCallback(() => setSwitchPhase(null), []);

  return { switchPhase, runSwitch, clearSwitchPhase };
}
