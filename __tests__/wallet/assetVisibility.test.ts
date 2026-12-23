import { Asset, AssetId } from '../../src/services/wallet/types';
import {
  buildMenuAssetList,
  compareAssetOrder,
  isAssetEnabled,
  isAssetVisible,
} from '../../src/services/wallet/assetUtils';
import type { AssetPreferences } from '../../src/services/settings/types';

describe('isAssetEnabled (issue #271 region/manage-assets gate)', () => {
  const noPrefs: AssetPreferences = {};

  it('core (non-removable) assets are enabled with no prefs', () => {
    expect(isAssetEnabled(Asset.fromId(AssetId.BTC), noPrefs)).toBe(true);
    expect(isAssetEnabled(Asset.fromId(AssetId.LBTC), noPrefs)).toBe(true);
    expect(isAssetEnabled(Asset.fromId(AssetId.USDT_LIQUID), noPrefs)).toBe(true);
  });

  it('removable regional assets are disabled with no prefs', () => {
    expect(isAssetEnabled(Asset.fromId(AssetId.DEPIX), noPrefs)).toBe(false);
    expect(isAssetEnabled(Asset.fromId(AssetId.EURX), noPrefs)).toBe(false);
    expect(isAssetEnabled(Asset.fromId(AssetId.MEXAS), noPrefs)).toBe(false);
  });

  it('enabled when order > 0', () => {
    expect(isAssetEnabled(Asset.fromId(AssetId.DEPIX), { [AssetId.DEPIX]: { order: 1 } })).toBe(
      true,
    );
    expect(isAssetEnabled(Asset.fromId(AssetId.EURX), { [AssetId.EURX]: { order: 5 } })).toBe(true);
  });

  it('disabled for region-disable (-1), manual-hide (< -1) and order 0', () => {
    expect(isAssetEnabled(Asset.fromId(AssetId.DEPIX), { [AssetId.DEPIX]: { order: -1 } })).toBe(
      false,
    );
    expect(isAssetEnabled(Asset.fromId(AssetId.DEPIX), { [AssetId.DEPIX]: { order: -3 } })).toBe(
      false,
    );
    expect(isAssetEnabled(Asset.fromId(AssetId.DEPIX), { [AssetId.DEPIX]: { order: 0 } })).toBe(
      false,
    );
  });

  it('explicit pref overrides the isRemovable default for core assets', () => {
    // A non-removable asset explicitly hidden via prefs is disabled.
    expect(
      isAssetEnabled(Asset.fromId(AssetId.USDT_LIQUID), { [AssetId.USDT_LIQUID]: { order: -1 } }),
    ).toBe(false);
  });
});

describe('isAssetVisible', () => {
  const depix = Asset.fromId(AssetId.DEPIX);

  it('shows a held regional asset with no pref (restore) or switched off (region change)', () => {
    const held = new Set([AssetId.DEPIX]);
    expect(isAssetVisible(depix, {}, held)).toBe(true);
    expect(isAssetVisible(depix, { [AssetId.DEPIX]: { order: -1 } }, held)).toBe(true);
    expect(isAssetVisible(depix, { [AssetId.DEPIX]: { order: -3 } }, held)).toBe(true);
    expect(isAssetVisible(depix, {}, new Set())).toBe(false);
  });

  it('keeps a held, switched-off asset at its Manage Assets slot in the menus', () => {
    const assets = [AssetId.DEPIX, AssetId.EURX].map(id => Asset.fromId(id));
    const prefs: AssetPreferences = {
      [AssetId.EURX]: { order: 1 },
      [AssetId.DEPIX]: { order: -3 },
    };
    const regionals = buildMenuAssetList(assets, {
      isVisible: asset => isAssetVisible(asset, prefs, new Set([AssetId.DEPIX])),
      compareOrder: compareAssetOrder(prefs),
    })
      .filter(asset => assets.includes(asset))
      .map(asset => asset.id);
    expect(regionals).toEqual([AssetId.EURX, AssetId.DEPIX]);
  });
});
