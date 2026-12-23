import { Asset, AssetId, AssetLiquidId } from '../../src/services/wallet/types';
import { isSwapAssetVisible } from '../../src/services/swap/types';
import { isAssetVisible } from '../../src/services/wallet/assetUtils';
import type { AssetPreferences } from '../../src/services/settings/types';

const noPrefs: AssetPreferences = {};
const visibility = (prefs: AssetPreferences, held: ReadonlySet<string> = new Set()) => ({
  isVisible: (asset: Asset) => isAssetVisible(asset, prefs, held),
});

describe('isSwapAssetVisible (issue #271 swap-tab gating)', () => {
  it('BTC and L-BTC are always visible (even while the registry is loading)', () => {
    expect(isSwapAssetVisible(Asset.fromId(AssetId.BTC), visibility(noPrefs), null)).toBe(true);
    expect(isSwapAssetVisible(Asset.fromId(AssetId.LBTC), visibility(noPrefs), null)).toBe(true);
  });

  it('USDt is always visible (deliberate deviation: no regression for L-BTC <-> USDt)', () => {
    expect(isSwapAssetVisible(Asset.fromId(AssetId.USDT_LIQUID), visibility(noPrefs), null)).toBe(
      true,
    );
    expect(
      isSwapAssetVisible(Asset.fromId(AssetId.USDT_LIQUID), visibility(noPrefs), new Set()),
    ).toBe(true);
  });

  it('MEXAS is hidden even when region-enabled AND present in the registry', () => {
    expect(
      isSwapAssetVisible(
        Asset.fromId(AssetId.MEXAS),
        visibility({ [AssetId.MEXAS]: { order: 1 } }),
        new Set([AssetLiquidId.MEX]),
      ),
    ).toBe(false);
  });

  it('DePix is visible only when region-enabled AND in the SideSwap registry', () => {
    const enabled: AssetPreferences = { [AssetId.DEPIX]: { order: 1 } };
    // enabled + in registry -> visible
    expect(
      isSwapAssetVisible(
        Asset.fromId(AssetId.DEPIX),
        visibility(enabled),
        new Set([AssetLiquidId.DePix]),
      ),
    ).toBe(true);
    // enabled + NOT in registry -> hidden (fail-closed)
    expect(isSwapAssetVisible(Asset.fromId(AssetId.DEPIX), visibility(enabled), new Set())).toBe(
      false,
    );
    // in registry + NOT region-enabled -> hidden
    expect(
      isSwapAssetVisible(
        Asset.fromId(AssetId.DEPIX),
        visibility(noPrefs),
        new Set([AssetLiquidId.DePix]),
      ),
    ).toBe(false);
    // registry still loading (null) -> hidden even if enabled (fail-closed)
    expect(isSwapAssetVisible(Asset.fromId(AssetId.DEPIX), visibility(enabled), null)).toBe(false);
  });

  it('a held DePix is visible while switched off, still only when in the registry', () => {
    const registry = new Set([AssetLiquidId.DePix]);
    const switchedOff: AssetPreferences = { [AssetId.DEPIX]: { order: -1 } };
    expect(
      isSwapAssetVisible(
        Asset.fromId(AssetId.DEPIX),
        visibility(switchedOff, new Set([AssetId.DEPIX])),
        registry,
      ),
    ).toBe(true);
    expect(
      isSwapAssetVisible(
        Asset.fromId(AssetId.DEPIX),
        visibility(noPrefs, new Set([AssetId.DEPIX])),
        new Set(),
      ),
    ).toBe(false);
  });

  it('EURx follows the same region + registry rule', () => {
    const enabled: AssetPreferences = { [AssetId.EURX]: { order: 2 } };
    expect(
      isSwapAssetVisible(
        Asset.fromId(AssetId.EURX),
        visibility(enabled),
        new Set([AssetLiquidId.EURx]),
      ),
    ).toBe(true);
    expect(isSwapAssetVisible(Asset.fromId(AssetId.EURX), visibility(enabled), new Set())).toBe(
      false,
    );
  });

  // Guards the registry gate, which compares asset.toLiquidId() against the SideSwap registry
  // ids. If toLiquidId() drifted (wrong hex / testnet id), the regional gate would silently
  // break while these tests — which build the Set from AssetLiquidId — stayed green.
  it('Asset.toLiquidId() maps regionals to the hex the registry gate relies on', () => {
    expect(Asset.fromId(AssetId.DEPIX).toLiquidId()).toBe(AssetLiquidId.DePix);
    expect(Asset.fromId(AssetId.EURX).toLiquidId()).toBe(AssetLiquidId.EURx);
    expect(Asset.fromId(AssetId.MEXAS).toLiquidId()).toBe(AssetLiquidId.MEX);
  });
});
