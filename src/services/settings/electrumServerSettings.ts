import type { GdkNetwork } from '../gdk/models/GdkConfig';
import { GdkNetworkName } from '../gdk/models/GdkConfig';
import type { AppSettings } from './types';

/**
 * Applies custom Electrum server overrides to GDK's network config and LWK.
 *
 * - Decides which network(s) need a full GDK cache wipe (GA_remove_account) when the override changes
 * - Verifies connectivity with a timeout after applying — GDK connect/login can succeed even when the
 *   Electrum endpoint is broken, leaving stale balances with no UI error
 */

/**
 * Max wait for custom Electrum save-time verification (GDK getSubaccounts refresh, LWK sync).
 *
 * Why verify exists: GDK connect/login can succeed while Electrum sync is broken, leaving
 * stale balances with no UI error. We probe with refresh/sync after reconnect.
 *
 * Why 60s (not 15s): refresh on valid servers (e.g. blockstream.info:700) often exceeds 15s on
 * emulator/slow networks, causing false "Could not connect" failures. 60s covers most real devices.
 * Flutter does not verify post-connect; this is an intentional RN stricter check with a generous cap.
 *
 * Tradeoff: invalid URLs keep the user on "Verifying server…" for up to 60s before rollback.
 * Very large wallets or LWK full sync may still exceed this — revisit if reported.
 */
export const ELECTRUM_VERIFY_TIMEOUT_MS = 60_000;

export class ElectrumVerificationError extends Error {
  readonly network: 'bitcoin' | 'liquid' | 'lwk';

  constructor(message: string, network: 'bitcoin' | 'liquid' | 'lwk') {
    super(message);
    this.name = 'ElectrumVerificationError';
    this.network = network;
  }
}

export type ElectrumServerConfigSnapshot = {
  enabled: boolean;
  btcUrl: string;
  liquidUrl: string;
};

function hasElectrumOverride(enabled: boolean, url: string): boolean {
  return enabled && !!url;
}

/**
 * Diff two Electrum config snapshots to find which network(s) had their
 * *effective* URL actually change (custom -> default, default -> custom, or
 * custom -> a different custom URL). Used to scope the GDK cache wipe
 * (GA_remove_account) to only the network(s) that changed, since it forces a
 * full Electrum rescan and is expensive to run unnecessarily.
 */
export function diffElectrumWipeTargets(
  prev: ElectrumServerConfigSnapshot,
  next: ElectrumServerConfigSnapshot,
): { bitcoin: boolean; liquid: boolean } {
  const prevBitcoin = hasElectrumOverride(prev.enabled, prev.btcUrl);
  const nextBitcoin = hasElectrumOverride(next.enabled, next.btcUrl);
  const prevLiquid = hasElectrumOverride(prev.enabled, prev.liquidUrl);
  const nextLiquid = hasElectrumOverride(next.enabled, next.liquidUrl);

  return {
    bitcoin: prevBitcoin !== nextBitcoin || (nextBitcoin && prev.btcUrl !== next.btcUrl),
    liquid: prevLiquid !== nextLiquid || (nextLiquid && prev.liquidUrl !== next.liquidUrl),
  };
}

export type ElectrumGdkRegistrar = {
  registerNetwork: (params: { name: string; network_details: GdkNetwork }) => Promise<void>;
  getNetworks: () => Promise<Record<string, GdkNetwork>>;
};

export type ElectrumLwkController = {
  setCustomElectrumUrl: (url: string | null) => void;
};

// GDK's register_network overwrites a network in place and get_networks returns the overwrite,
// so GDK's own servers survive only in this copy, taken before the first registration.
let gdkBuiltInNetworks: Record<string, GdkNetwork> | undefined;

// Explicit, so certificate checking never depends on GDK's default.
function registerVerifiedNetwork(
  gdk: ElectrumGdkRegistrar,
  name: GdkNetworkName,
  details: GdkNetwork,
): Promise<void> {
  return gdk.registerNetwork({
    name,
    network_details: { ...details, electrum_tls_validate_domain: true },
  });
}

export async function applyElectrumServerSettings(
  settings: AppSettings,
  gdk: ElectrumGdkRegistrar,
  lwk: ElectrumLwkController,
): Promise<void> {
  gdkBuiltInNetworks ??= await gdk.getNetworks();
  const btcUrl = settings.customElectrumServerEnabled ? settings.customElectrumServerBtcUrl : '';
  const liquidUrl = settings.customElectrumServerEnabled
    ? settings.customElectrumServerLiquidUrl
    : '';

  const btcBase = gdkBuiltInNetworks[GdkNetworkName.BITCOIN_MAINNET];
  if (btcBase) {
    await registerVerifiedNetwork(gdk, GdkNetworkName.BITCOIN_MAINNET, {
      ...btcBase,
      ...(btcUrl ? { electrum_url: btcUrl } : {}),
    });
  }

  const liquidBase = gdkBuiltInNetworks[GdkNetworkName.LIQUID_MAINNET];
  if (liquidBase) {
    await registerVerifiedNetwork(gdk, GdkNetworkName.LIQUID_MAINNET, {
      ...liquidBase,
      electrum_tls: true,
      ...(liquidUrl ? { electrum_url: liquidUrl } : {}),
    });
  }

  lwk.setCustomElectrumUrl(liquidUrl || null);
}

async function withElectrumTimeout<T>(
  promise: Promise<T>,
  network: 'bitcoin' | 'liquid' | 'lwk',
): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timeoutId = setTimeout(
          () => reject(new ElectrumVerificationError('Electrum server timed out', network)),
          ELECTRUM_VERIFY_TIMEOUT_MS,
        );
      }),
    ]);
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
  }
}

export type ElectrumGdkConnectivityVerifier = {
  verifyBitcoinElectrum: () => Promise<void>;
  verifyLiquidElectrum: () => Promise<void>;
};

export async function verifyCustomElectrumGdkConnectivity(
  settings: AppSettings,
  verifier: ElectrumGdkConnectivityVerifier,
): Promise<void> {
  if (!settings.customElectrumServerEnabled) {
    return;
  }

  if (settings.customElectrumServerBtcUrl) {
    await withElectrumTimeout(verifier.verifyBitcoinElectrum(), 'bitcoin');
  }

  if (settings.customElectrumServerLiquidUrl) {
    await withElectrumTimeout(verifier.verifyLiquidElectrum(), 'liquid');
  }
}

export async function verifyCustomElectrumLwkConnectivity(
  settings: AppSettings,
  syncLwkWallet: () => Promise<void>,
): Promise<void> {
  if (!settings.customElectrumServerEnabled || !settings.customElectrumServerLiquidUrl) {
    return;
  }

  await withElectrumTimeout(syncLwkWallet(), 'lwk');
}
