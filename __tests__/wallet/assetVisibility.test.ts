import { Asset, AssetId } from '../../src/services/wallet/types';
import { isAssetEnabled } from '../../src/services/wallet/assetUtils';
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
