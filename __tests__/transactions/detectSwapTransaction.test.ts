import { detectSwapTransaction } from '../../src/services/transactions/detectSwapTransaction';
import { AssetLiquidId } from '../../src/services/wallet/types';
import {
  GdkTransactionType,
  type GdkTransaction,
  type GdkTransactionInOut,
} from '../../src/services/gdk/models/GdkTransaction';

const LBTC = AssetLiquidId.LBTC;
const USDT = AssetLiquidId.USDt;
const DEPIX = AssetLiquidId.DePix;

function relevant(assetId: string, satoshi: number, isOutput: boolean): GdkTransactionInOut {
  return {
    asset_id: assetId,
    satoshi,
    is_relevant: true,
    is_output: isOutput,
  };
}

function tx(over: Partial<GdkTransaction>): GdkTransaction {
  return {
    type: GdkTransactionType.MIXED,
    fee: 0,
    ...over,
  };
}

describe('detectSwapTransaction', () => {
  it('detects L-BTC ↔ USDt Instant Swap', () => {
    const result = detectSwapTransaction(
      tx({
        fee: 100,
        satoshi: { [LBTC]: -50_000, [USDT]: 5_000_000 },
        inputs: [relevant(LBTC, 50_000, false)],
        outputs: [relevant(USDT, 5_000_000, true)],
      }),
    );

    expect(result.type).toBe(GdkTransactionType.SWAP);
    expect(result.swap_outgoing_asset_id).toBe(LBTC);
    expect(result.swap_outgoing_satoshi).toBe(-50_000);
    expect(result.swap_incoming_asset_id).toBe(USDT);
    expect(result.swap_incoming_satoshi).toBe(5_000_000);
  });

  it('detects USDt ↔ DePix with no L-BTC leg', () => {
    const result = detectSwapTransaction(
      tx({
        fee: 0,
        satoshi: { [USDT]: -5_000_000, [DEPIX]: 25_770_000 },
        inputs: [relevant(USDT, 5_000_000, false)],
        outputs: [relevant(DEPIX, 25_770_000, true)],
      }),
    );

    expect(result.type).toBe(GdkTransactionType.SWAP);
    expect(result.swap_outgoing_asset_id).toBe(USDT);
    expect(result.swap_outgoing_satoshi).toBe(-5_000_000);
    expect(result.swap_incoming_asset_id).toBe(DEPIX);
    expect(result.swap_incoming_satoshi).toBe(25_770_000);
  });

  it('detects USDt ↔ DePix when L-BTC is fee-only (3 satoshi keys)', () => {
    const fee = 250;
    const result = detectSwapTransaction(
      tx({
        fee,
        satoshi: { [USDT]: -5_000_000, [DEPIX]: 25_770_000, [LBTC]: -fee },
        inputs: [relevant(USDT, 5_000_000, false), relevant(LBTC, fee, false)],
        outputs: [relevant(DEPIX, 25_770_000, true)],
      }),
    );

    expect(result.type).toBe(GdkTransactionType.SWAP);
    expect(result.swap_outgoing_asset_id).toBe(USDT);
    expect(result.swap_incoming_asset_id).toBe(DEPIX);
  });

  it('detects DePix → USDt (reverse direction)', () => {
    const result = detectSwapTransaction(
      tx({
        satoshi: { [DEPIX]: -25_770_000, [USDT]: 5_000_000 },
        inputs: [relevant(DEPIX, 25_770_000, false)],
        outputs: [relevant(USDT, 5_000_000, true)],
      }),
    );

    expect(result.type).toBe(GdkTransactionType.SWAP);
    expect(result.swap_outgoing_asset_id).toBe(DEPIX);
    expect(result.swap_incoming_asset_id).toBe(USDT);
  });

  it('does not reclassify a plain USDt send with L-BTC fee', () => {
    const fee = 34;
    const result = detectSwapTransaction(
      tx({
        type: GdkTransactionType.OUTGOING,
        fee,
        satoshi: { [USDT]: -5_000_000, [LBTC]: -fee },
        inputs: [relevant(USDT, 5_000_000, false), relevant(LBTC, fee, false)],
        outputs: [],
      }),
    );

    expect(result.type).toBe(GdkTransactionType.OUTGOING);
    expect(result.swap_outgoing_asset_id).toBeUndefined();
  });

  it('does not reclassify a plain USDt receive', () => {
    const result = detectSwapTransaction(
      tx({
        type: GdkTransactionType.INCOMING,
        satoshi: { [USDT]: 5_000_000 },
        inputs: [],
        outputs: [relevant(USDT, 5_000_000, true)],
      }),
    );

    expect(result.type).toBe(GdkTransactionType.INCOMING);
    expect(result.swap_outgoing_asset_id).toBeUndefined();
  });

  it('keeps L-BTC as a real swap leg when |amount| > fee', () => {
    const fee = 100;
    const result = detectSwapTransaction(
      tx({
        fee,
        satoshi: { [LBTC]: -(50_000 + fee), [USDT]: 5_000_000 },
        inputs: [relevant(LBTC, 50_000 + fee, false)],
        outputs: [relevant(USDT, 5_000_000, true)],
      }),
    );

    expect(result.type).toBe(GdkTransactionType.SWAP);
    expect(result.swap_outgoing_asset_id).toBe(LBTC);
    expect(result.swap_incoming_asset_id).toBe(USDT);
  });

  // Pins |L-BTC| <= fee → drop as fee-only, even when the L-BTC leg is a real (tiny)
  // receive. Unlikely under SideSwap mins; without this, a dust L-BTC + opposing asset
  // would look like a 2-leg swap before the drop and a plain SEND/RECEIVE after.
  it('drops a real L-BTC leg when |amount| <= fee (not reclassified as swap)', () => {
    const fee = 34;
    const lbtcReceive = 30;
    const result = detectSwapTransaction(
      tx({
        type: GdkTransactionType.OUTGOING,
        fee,
        satoshi: { [USDT]: -5_000_000, [LBTC]: lbtcReceive },
        inputs: [relevant(USDT, 5_000_000, false)],
        outputs: [relevant(LBTC, lbtcReceive, true)],
      }),
    );

    expect(result.type).toBe(GdkTransactionType.OUTGOING);
    expect(result.swap_outgoing_asset_id).toBeUndefined();
    expect(result.swap_incoming_asset_id).toBeUndefined();
  });
});
