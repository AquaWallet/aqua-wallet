export enum NetworkReconnectPhase {
  disconnecting = 'disconnecting',
  connectingNetworks = 'connectingNetworks',
  verifyingElectrum = 'verifyingElectrum',
  syncingWallet = 'syncingWallet',
  finalizing = 'finalizing',
}

export type ReconnectOptions = {
  onPhase?: (phase: NetworkReconnectPhase) => void;
  /** Which network(s) had their effective Electrum URL actually change — only those get their GDK cache wiped. */
  wipeGdkCache?: { bitcoin?: boolean; liquid?: boolean };
};

export type ConnectWithMnemonicOptions = {
  onPhase?: (phase: NetworkReconnectPhase) => void;
};
