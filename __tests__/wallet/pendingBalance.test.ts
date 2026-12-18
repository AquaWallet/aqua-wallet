import { Asset, AssetId } from '../../src/services/wallet/types';
import {
  buildUtxoSnapshot,
  computeCorrections,
  computeOutflow,
  deriveChange,
  isSpendSettled,
  type PendingSpend,
} from '../../src/services/wallet/pendingBalance';
import type { GdkUtxo } from '../../src/services/gdk/models/GdkConfig';
import { AssetLiquidId } from '../../src/services/wallet/types';

/**
 * A snapshot holding the given UTXOs, covering every spend the tests reference.
 * `amount` is the credited value: supply it wherever a test turns on how much of the
 * change has landed, which includes settlement, not just partial crediting.
 */
const snapshotOf = (
  utxos: [txHash: string, vout: number, assetId: AssetId, amount?: number][],
  covers: string[] = ['send1', 'send2', 'usdt1', 'rbf1'],
) =>
  buildUtxoSnapshot(
    utxos.map(([txHash, vout, assetId, amount]) => ({
      txHash,
      vout,
      assetId,
      amount: amount ?? Number.MAX_SAFE_INTEGER,
    })),
    covers,
  );

describe('computeOutflow (per-asset debits of one broadcast)', () => {
  it('debits amount and fee from the sent asset when the fee is in that asset', () => {
    // Taxi: the L-USDt send pays its fee in L-USDt, leaving L-BTC untouched
    expect(
      computeOutflow({
        asset: Asset.fromId(AssetId.USDT_LIQUID),
        amount: 5_000_000,
        feeAmount: 20_000,
        feeInAsset: true,
      }),
    ).toEqual({ [AssetId.USDT_LIQUID]: 5_020_000 });
  });

  it('debits two assets when a Liquid send pays its fee in the policy asset', () => {
    expect(
      computeOutflow({
        asset: Asset.fromId(AssetId.USDT_LIQUID),
        amount: 5_000_000,
        feeAmount: 129,
      }),
    ).toEqual({ [AssetId.USDT_LIQUID]: 5_000_000, [AssetId.LBTC]: 129 });
  });

  it('collapses to one entry when the sent asset already pays the fee', () => {
    expect(
      computeOutflow({
        asset: Asset.fromId(AssetId.BTC),
        amount: 50_000,
        feeAmount: 2_000,
      }),
    ).toEqual({ [AssetId.BTC]: 52_000 });
  });
});

describe('computeCorrections (issue #605)', () => {
  // The reported case: the wallet held 6727 + 4975; the send consumed the 6727 input
  // (1000 to the recipient, 129 fee, 5598 change). GDK's mid-flight view is 4975.
  const send: PendingSpend = {
    txHash: 'send1',
    outflow: { [AssetId.LBTC]: 1129 },
    change: { [AssetId.LBTC]: 5598 },
    spentOutpoints: [{ txHash: 'funding1', vout: 0 }],
  };

  it('subtracts the outflow before any snapshot exists', () => {
    // Balances still predate the broadcast: 11702 − 1129 = 10573
    expect(computeCorrections([send], null)).toEqual({ [AssetId.LBTC]: -1129 });
  });

  it('subtracts the outflow while GDK still holds the spent inputs', () => {
    // GDK has not noticed the tx (stale-high, e.g. a Taxi broadcast via LWK)
    const snapshot = snapshotOf([
      ['funding1', 0, AssetId.LBTC],
      ['other', 1, AssetId.LBTC],
    ]);

    expect(computeCorrections([send], snapshot)).toEqual({ [AssetId.LBTC]: -1129 });
  });

  it('credits the uncredited change once GDK has debited the inputs — the #605 dip', () => {
    // Inputs locked at broadcast, change not yet indexed: 4975 + 5598 = 10573
    const snapshot = snapshotOf([['other', 1, AssetId.LBTC]]);

    expect(computeCorrections([send], snapshot)).toEqual({ [AssetId.LBTC]: 5598 });
  });

  it('is empty once the change output appears, and reports the spend settled', () => {
    // The change output lands at exactly its expected amount — the boundary the
    // settlement test sits on, and the only value production ever presents.
    const snapshot = snapshotOf([
      ['other', 1, AssetId.LBTC],
      ['send1', 1, AssetId.LBTC, 5598],
    ]);

    expect(computeCorrections([send], snapshot)).toEqual({});
    expect(isSpendSettled(send, snapshot)).toBe(true);
  });

  it('sums concurrent spends per asset, whatever phase each is in', () => {
    const second: PendingSpend = {
      txHash: 'send2',
      outflow: { [AssetId.LBTC]: 2000 },
      change: { [AssetId.LBTC]: 2975 },
      spentOutpoints: [{ txHash: 'other', vout: 1 }],
    };
    // First spend's inputs are gone (credit its change); the second still holds its own
    const snapshot = snapshotOf([['other', 1, AssetId.LBTC]]);

    expect(computeCorrections([send, second], snapshot)).toEqual({
      [AssetId.LBTC]: 5598 - 2000,
    });
  });

  it('corrects each debited asset of a multi-asset spend independently', () => {
    const usdtSend: PendingSpend = {
      txHash: 'usdt1',
      outflow: { [AssetId.USDT_LIQUID]: 5_000_000, [AssetId.LBTC]: 129 },
      change: { [AssetId.USDT_LIQUID]: 1_000_000, [AssetId.LBTC]: 4871 },
      spentOutpoints: [{ txHash: 'u1', vout: 0 }],
    };
    // Inputs debited; the USDt change already landed, the L-BTC change has not
    const snapshot = snapshotOf([['usdt1', 0, AssetId.USDT_LIQUID]]);

    expect(computeCorrections([usdtSend], snapshot)).toEqual({ [AssetId.LBTC]: 4871 });
  });

  it('supports a negative change entry (an RBF fee bump)', () => {
    const rbf: PendingSpend = {
      txHash: 'rbf1',
      outflow: { [AssetId.BTC]: 300 },
      change: { [AssetId.BTC]: -300 },
      spentOutpoints: [{ txHash: 'orig-input', vout: 0 }],
    };
    const beforeIndexing = snapshotOf([['unrelated', 0, AssetId.BTC]]);
    const afterIndexing = snapshotOf([['rbf1', 1, AssetId.BTC]]);

    expect(computeCorrections([rbf], beforeIndexing)).toEqual({ [AssetId.BTC]: -300 });
    expect(computeCorrections([rbf], afterIndexing)).toEqual({});
  });

  it('falls back to the outflow when the spend has no outpoints to check', () => {
    // An empty list proves nothing — treating "found none" as "GDK applied the tx"
    // would credit change that was never debited
    const noOutpoints: PendingSpend = { ...send, spentOutpoints: [] };

    expect(computeCorrections([noOutpoints], snapshotOf([]))).toEqual({ [AssetId.LBTC]: -1129 });
    expect(isSpendSettled(noOutpoints, snapshotOf([]))).toBe(false);
  });

  it('falls back to the outflow for a spend the snapshot does not cover', () => {
    // Registered mid-fetch, or on a network this snapshot never queried
    const snapshot = snapshotOf([['other', 1, AssetId.LBTC]], ['someone-else']);

    expect(computeCorrections([send], snapshot)).toEqual({ [AssetId.LBTC]: -1129 });
  });

  it('does not credit change early when another output of the tx lands first', () => {
    // A self-send puts a non-change output of the same tx and asset in the set
    const snapshot = snapshotOf([['send1', 0, AssetId.LBTC, 1000]]);

    expect(computeCorrections([send], snapshot)).toEqual({ [AssetId.LBTC]: 5598 });
  });

  it('settles a change-free spend as soon as its inputs are gone', () => {
    // Taxi payjoins expose no change amount, so only the inputs can prove settlement
    const changeFree: PendingSpend = { ...send, change: {} };

    expect(isSpendSettled(changeFree, snapshotOf([]))).toBe(true);
    expect(isSpendSettled(changeFree, snapshotOf([['funding1', 0, AssetId.LBTC]]))).toBe(false);
  });
});

describe('deriveChange (expected change of one broadcast)', () => {
  const lusdt = Asset.fromId(AssetId.USDT_LIQUID);
  const enabled = new Set([AssetId.BTC, AssetId.LBTC, AssetId.USDT_LIQUID]);
  const input = (assetId: string | undefined, satoshi: number): GdkUtxo =>
    ({ txhash: 'funding1', pt_idx: 0, subaccount: 0, satoshi, asset_id: assetId } as GdkUtxo);

  it('prefers change_amount, filtered to positive entries of enabled assets', () => {
    expect(
      deriveChange({
        asset: lusdt,
        outflow: { [AssetId.USDT_LIQUID]: 1_000, [AssetId.LBTC]: 129 },
        changeAmount: {
          [AssetLiquidId.LBTC]: 5_598,
          [AssetLiquidId.USDt]: 0,
          'unknown-liquid-id': 777,
        },
        inputs: [input(AssetLiquidId.LBTC, 999_999)],
        enabledAssets: enabled,
      }),
    ).toEqual({ [AssetId.LBTC]: 5_598 });
  });

  it('derives inputs − outflow per asset when change_amount is absent', () => {
    expect(
      deriveChange({
        asset: lusdt,
        outflow: { [AssetId.USDT_LIQUID]: 1_000, [AssetId.LBTC]: 129 },
        changeAmount: undefined,
        inputs: [input(AssetLiquidId.USDt, 5_000), input(AssetLiquidId.LBTC, 6_727)],
        enabledAssets: enabled,
      }),
    ).toEqual({ [AssetId.USDT_LIQUID]: 4_000, [AssetId.LBTC]: 6_598 });
  });

  it('skips a Liquid input with no asset id instead of attributing it to BTC', () => {
    // A fabricated BTC credit could never be retired: the snapshot never queries
    // the Bitcoin network for a Liquid-only spend
    expect(
      deriveChange({
        asset: lusdt,
        outflow: { [AssetId.USDT_LIQUID]: 1_000 },
        changeAmount: undefined,
        inputs: [input(undefined, 6_727)],
        enabledAssets: enabled,
      }),
    ).toEqual({});
  });

  it('attributes a Bitcoin input with no asset id to BTC', () => {
    expect(
      deriveChange({
        asset: Asset.fromId(AssetId.BTC),
        outflow: { [AssetId.BTC]: 687 },
        changeAmount: undefined,
        inputs: [input(undefined, 6_727)],
        enabledAssets: enabled,
      }),
    ).toEqual({ [AssetId.BTC]: 6_040 });
  });

  it('derives no change without inputs — a sweep legitimately has none', () => {
    expect(
      deriveChange({
        asset: lusdt,
        outflow: { [AssetId.USDT_LIQUID]: 1_000 },
        changeAmount: {},
        inputs: [],
        enabledAssets: enabled,
      }),
    ).toEqual({});
  });
});
