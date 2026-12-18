import type { GdkNetwork } from '../../src/services/gdk/models/GdkConfig';
import { GdkNetworkName } from '../../src/services/gdk/models/GdkConfig';
import {
  applyElectrumServerSettings,
  ElectrumVerificationError,
  verifyCustomElectrumGdkConnectivity,
  verifyCustomElectrumLwkConnectivity,
  diffElectrumWipeTargets,
  ELECTRUM_VERIFY_TIMEOUT_MS,
} from '../../src/services/settings/electrumServerSettings';
import { DEFAULT_APP_SETTINGS } from '../../src/services/settings/types';

const btcBase: GdkNetwork = {
  electrum_url: 'blockstream.info:700',
};

const liquidBase: GdkNetwork = {
  electrum_url: 'blockstream.info:995',
  electrum_tls: false,
};

function createGdkMock() {
  // As in GDK: register_network replaces the entry, and get_networks returns the replacement.
  const registry: Record<string, GdkNetwork> = {
    [GdkNetworkName.BITCOIN_MAINNET]: btcBase,
    [GdkNetworkName.LIQUID_MAINNET]: liquidBase,
  };
  const registerNetwork = jest.fn(
    async ({ name, network_details }: { name: string; network_details: GdkNetwork }) => {
      registry[name] = network_details;
    },
  );
  const getNetworks = jest.fn(
    async (): Promise<Record<string, GdkNetwork>> => JSON.parse(JSON.stringify(registry)),
  );

  return { registerNetwork, getNetworks, registry };
}

describe('applyElectrumServerSettings', () => {
  it('re-registers Bitcoin and Liquid from GDK defaults when custom mode is off', async () => {
    const gdk = createGdkMock();
    const lwk = { setCustomElectrumUrl: jest.fn() };

    await applyElectrumServerSettings(
      {
        ...DEFAULT_APP_SETTINGS,
        customElectrumServerEnabled: false,
        customElectrumServerBtcUrl: 'electrum.bitaroo.net:50002',
        customElectrumServerLiquidUrl: 'electrum.zzz.invalid.com:50002',
      },
      gdk,
      lwk,
    );

    expect(gdk.registerNetwork).toHaveBeenCalledTimes(2);
    expect(gdk.registerNetwork).toHaveBeenCalledWith({
      name: GdkNetworkName.BITCOIN_MAINNET,
      network_details: { ...btcBase, electrum_tls_validate_domain: true },
    });
    expect(gdk.registerNetwork).toHaveBeenCalledWith({
      name: GdkNetworkName.LIQUID_MAINNET,
      network_details: { ...liquidBase, electrum_tls: true, electrum_tls_validate_domain: true },
    });
    expect(lwk.setCustomElectrumUrl).toHaveBeenCalledWith(null);
  });

  it('registers custom Bitcoin and Liquid URLs when custom mode is on', async () => {
    const gdk = createGdkMock();
    const lwk = { setCustomElectrumUrl: jest.fn() };

    await applyElectrumServerSettings(
      {
        ...DEFAULT_APP_SETTINGS,
        customElectrumServerEnabled: true,
        customElectrumServerBtcUrl: 'electrum.bitaroo.net:50002',
        customElectrumServerLiquidUrl: 'electrum.blockstream.info:50002',
      },
      gdk,
      lwk,
    );

    expect(gdk.registerNetwork).toHaveBeenCalledWith({
      name: GdkNetworkName.BITCOIN_MAINNET,
      network_details: {
        ...btcBase,
        electrum_url: 'electrum.bitaroo.net:50002',
        electrum_tls_validate_domain: true,
      },
    });
    expect(gdk.registerNetwork).toHaveBeenCalledWith({
      name: GdkNetworkName.LIQUID_MAINNET,
      network_details: {
        ...liquidBase,
        electrum_tls: true,
        electrum_url: 'electrum.blockstream.info:50002',
        electrum_tls_validate_domain: true,
      },
    });
    expect(lwk.setCustomElectrumUrl).toHaveBeenCalledWith('electrum.blockstream.info:50002');
  });

  it.each([
    {
      change: 'custom mode is turned off',
      next: {
        customElectrumServerEnabled: false,
        customElectrumServerBtcUrl: '',
        customElectrumServerLiquidUrl: '',
      },
      btcUrl: 'blockstream.info:700',
      liquidUrl: 'blockstream.info:995',
    },
    {
      change: 'the Bitcoin URL is cleared',
      next: {
        customElectrumServerEnabled: true,
        customElectrumServerBtcUrl: '',
        customElectrumServerLiquidUrl: 'electrum.blockstream.info:50002',
      },
      btcUrl: 'blockstream.info:700',
      liquidUrl: 'electrum.blockstream.info:50002',
    },
    {
      change: 'the Liquid URL is cleared',
      next: {
        customElectrumServerEnabled: true,
        customElectrumServerBtcUrl: 'electrum.bitaroo.net:50002',
        customElectrumServerLiquidUrl: '',
      },
      btcUrl: 'electrum.bitaroo.net:50002',
      liquidUrl: 'blockstream.info:995',
    },
  ])(
    "falls back to GDK's built-in server, not the last custom one, when $change",
    async ({ next, btcUrl, liquidUrl }) => {
      const gdk = createGdkMock();
      const lwk = { setCustomElectrumUrl: jest.fn() };
      await applyElectrumServerSettings(
        {
          ...DEFAULT_APP_SETTINGS,
          customElectrumServerEnabled: true,
          customElectrumServerBtcUrl: 'electrum.bitaroo.net:50002',
          customElectrumServerLiquidUrl: 'electrum.blockstream.info:50002',
        },
        gdk,
        lwk,
      );

      await applyElectrumServerSettings({ ...DEFAULT_APP_SETTINGS, ...next }, gdk, lwk);

      expect(gdk.registry[GdkNetworkName.BITCOIN_MAINNET].electrum_url).toBe(btcUrl);
      expect(gdk.registry[GdkNetworkName.LIQUID_MAINNET].electrum_url).toBe(liquidUrl);
    },
  );
});

describe('verifyCustomElectrumGdkConnectivity', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('verifies only networks with custom URLs', async () => {
    const verifyBitcoinElectrum = jest.fn(async () => {});
    const verifyLiquidElectrum = jest.fn(async () => {});

    await verifyCustomElectrumGdkConnectivity(
      {
        ...DEFAULT_APP_SETTINGS,
        customElectrumServerEnabled: true,
        customElectrumServerBtcUrl: 'electrum.bitaroo.net:50002',
        customElectrumServerLiquidUrl: '',
      },
      { verifyBitcoinElectrum, verifyLiquidElectrum },
    );

    expect(verifyBitcoinElectrum).toHaveBeenCalledTimes(1);
    expect(verifyLiquidElectrum).not.toHaveBeenCalled();
  });

  it('throws ElectrumVerificationError on timeout', async () => {
    const verifyBitcoinElectrum = jest.fn(() => new Promise<void>(() => {}));

    const promise = verifyCustomElectrumGdkConnectivity(
      {
        ...DEFAULT_APP_SETTINGS,
        customElectrumServerEnabled: true,
        customElectrumServerBtcUrl: 'electrum.zzz.invalid.com:50002',
        customElectrumServerLiquidUrl: '',
      },
      {
        verifyBitcoinElectrum,
        verifyLiquidElectrum: jest.fn(async () => {}),
      },
    );

    jest.advanceTimersByTime(ELECTRUM_VERIFY_TIMEOUT_MS + 1);

    await expect(promise).rejects.toBeInstanceOf(ElectrumVerificationError);
  });
});

describe('verifyCustomElectrumLwkConnectivity', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('skips when custom mode is off or liquid URL is empty', async () => {
    const syncLwkWallet = jest.fn(async () => {});

    await verifyCustomElectrumLwkConnectivity(
      {
        ...DEFAULT_APP_SETTINGS,
        customElectrumServerEnabled: true,
        customElectrumServerBtcUrl: 'electrum.bitaroo.net:50002',
        customElectrumServerLiquidUrl: '',
      },
      syncLwkWallet,
    );

    expect(syncLwkWallet).not.toHaveBeenCalled();
  });

  it('syncs LWK when liquid URL is set', async () => {
    const syncLwkWallet = jest.fn(async () => {});

    await verifyCustomElectrumLwkConnectivity(
      {
        ...DEFAULT_APP_SETTINGS,
        customElectrumServerEnabled: true,
        customElectrumServerBtcUrl: '',
        customElectrumServerLiquidUrl: 'electrum.blockstream.info:50002',
      },
      syncLwkWallet,
    );

    expect(syncLwkWallet).toHaveBeenCalledTimes(1);
  });

  it('throws ElectrumVerificationError on LWK sync timeout', async () => {
    const syncLwkWallet = jest.fn(() => new Promise<void>(() => {}));

    const promise = verifyCustomElectrumLwkConnectivity(
      {
        ...DEFAULT_APP_SETTINGS,
        customElectrumServerEnabled: true,
        customElectrumServerBtcUrl: '',
        customElectrumServerLiquidUrl: 'electrum.zzz.invalid.com:50002',
      },
      syncLwkWallet,
    );

    jest.advanceTimersByTime(ELECTRUM_VERIFY_TIMEOUT_MS + 1);

    await expect(promise).rejects.toBeInstanceOf(ElectrumVerificationError);
  });
});

describe('diffElectrumWipeTargets', () => {
  const disabled = { enabled: false, btcUrl: '', liquidUrl: '' };

  it('flags nothing when going from default to default', () => {
    expect(diffElectrumWipeTargets(disabled, disabled)).toEqual({ bitcoin: false, liquid: false });
  });

  it('flags only bitcoin when enabling a custom BTC-only URL', () => {
    const next = { enabled: true, btcUrl: 'electrum.bitaroo.net:50002', liquidUrl: '' };
    expect(diffElectrumWipeTargets(disabled, next)).toEqual({ bitcoin: true, liquid: false });
  });

  it('flags only liquid when enabling a custom Liquid-only URL', () => {
    const next = { enabled: true, btcUrl: '', liquidUrl: 'blockstream.info:995' };
    expect(diffElectrumWipeTargets(disabled, next)).toEqual({ bitcoin: false, liquid: true });
  });

  it('flags both when enabling custom URLs for both networks', () => {
    const next = {
      enabled: true,
      btcUrl: 'electrum.bitaroo.net:50002',
      liquidUrl: 'blockstream.info:995',
    };
    expect(diffElectrumWipeTargets(disabled, next)).toEqual({ bitcoin: true, liquid: true });
  });

  it('flags only bitcoin when reverting a BTC-only custom config back to default', () => {
    const prev = { enabled: true, btcUrl: 'electrum.bitaroo.net:50002', liquidUrl: '' };
    expect(diffElectrumWipeTargets(prev, disabled)).toEqual({ bitcoin: true, liquid: false });
  });

  it('flags nothing when re-confirming an unchanged custom config', () => {
    const config = {
      enabled: true,
      btcUrl: 'electrum.bitaroo.net:50002',
      liquidUrl: 'blockstream.info:995',
    };
    expect(diffElectrumWipeTargets(config, config)).toEqual({ bitcoin: false, liquid: false });
  });

  it('flags only bitcoin when only the BTC URL text changes', () => {
    const prev = {
      enabled: true,
      btcUrl: 'electrum.bitaroo.net:50002',
      liquidUrl: 'blockstream.info:995',
    };
    const next = {
      enabled: true,
      btcUrl: 'electrum.blockstream.info:50002',
      liquidUrl: 'blockstream.info:995',
    };
    expect(diffElectrumWipeTargets(prev, next)).toEqual({ bitcoin: true, liquid: false });
  });

  it('flags nothing for a network whose URL was already blank in both configs, even while enabled', () => {
    // BTC field left blank in both — BTC was never actually overridden, just riding on Liquid's custom mode.
    const prev = { enabled: true, btcUrl: '', liquidUrl: 'blockstream.info:995' };
    const next = { enabled: true, btcUrl: '', liquidUrl: 'blockstream.info:700' };
    expect(diffElectrumWipeTargets(prev, next)).toEqual({ bitcoin: false, liquid: true });
  });
});
