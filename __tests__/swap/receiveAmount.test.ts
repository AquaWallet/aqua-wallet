/**
 * Characterization tests for computeSwapReceiveAmount — the live receive-side estimate shown in
 * the swap form. Peg expectations are computed via the real calculatePegFees so these tests pin
 * the routing, not a reimplementation of the fee math. Price fixtures pin their asset id and
 * direction to literals rather than deriving them from getSwapAssetLiquidId, so a regression in
 * that helper cannot shift fixture and matcher together.
 */

import { Asset, AssetId, AssetLiquidId } from '../../src/services/wallet/types';
import {
  computeSwapReceiveAmount,
  type ComputeSwapReceiveAmountParams,
} from '../../src/services/swap/receiveAmount';
import { calculatePegFees } from '../../src/services/swap/swapLimits';
import type {
  PriceStreamResult,
  ServerStatusResult,
} from '../../src/services/swap/sideswap/SideSwapTypes';

const btc = Asset.fromId(AssetId.BTC);
const lbtc = Asset.fromId(AssetId.LBTC);
const usdt = Asset.fromId(AssetId.USDT_LIQUID);
const lightning = Asset.fromId(AssetId.LIGHTNING);

const status = (over: Partial<ServerStatusResult> = {}): ServerStatusResult => ({
  elements_fee_rate: 0.1,
  min_peg_in_amount: 10000,
  min_peg_out_amount: 25000,
  server_fee_percent_peg_in: 0.1,
  server_fee_percent_peg_out: 0.1,
  ...over,
});

/** Defaults to a live L-BTC -> USDt stream: counter-asset USDt, sending L-BTC. */
const price = (over: Partial<PriceStreamResult> = {}): PriceStreamResult => ({
  asset: AssetLiquidId.USDt,
  send_bitcoins: true,
  send_amount: 100_000,
  recv_amount: 250,
  price: 0.0025,
  fixed_fee: 100,
  subscribe_id: 1,
  ...over,
});

const compute = (params: Partial<ComputeSwapReceiveAmountParams> = {}) =>
  computeSwapReceiveAmount({
    deliverAsset: lbtc,
    receiveAsset: usdt,
    deliverAmount: 100_000,
    sideswapPrice: null,
    serverStatus: null,
    pegBtcFeeRate: 2,
    ...params,
  });

describe('computeSwapReceiveAmount', () => {
  describe('peg orders', () => {
    it('routes peg-in through calculatePegFees', () => {
      const serverStatus = status();
      expect(
        compute({ deliverAsset: btc, receiveAsset: lbtc, deliverAmount: 250_000, serverStatus }),
      ).toBe(calculatePegFees(250_000, true, serverStatus, 2).receiveAmount);
    });

    it('routes peg-out through calculatePegFees with the same fee rate', () => {
      const serverStatus = status();
      expect(
        compute({
          deliverAsset: lbtc,
          receiveAsset: btc,
          deliverAmount: 500_000,
          serverStatus,
          pegBtcFeeRate: 4,
        }),
      ).toBe(calculatePegFees(500_000, false, serverStatus, 4).receiveAmount);
    });

    it('quotes a peg even with no server status (fallback fee constants)', () => {
      expect(compute({ deliverAsset: btc, receiveAsset: lbtc, deliverAmount: 250_000 })).toBe(
        calculatePegFees(250_000, true, null, 2).receiveAmount,
      );
    });
  });

  describe('atomic swaps', () => {
    it('applies the effective rate with floor rounding (L-BTC -> USDt)', () => {
      // 12345 * 250 / 100000 = 30.8625 -> 30
      expect(compute({ deliverAmount: 12_345, sideswapPrice: price() })).toBe(30);
    });

    it('applies the effective rate in the USDt -> L-BTC direction', () => {
      const sideswapPrice = price({
        send_bitcoins: false,
        send_amount: 250,
        recv_amount: 100_000,
      });
      expect(
        compute({ deliverAsset: usdt, receiveAsset: lbtc, deliverAmount: 100, sideswapPrice }),
      ).toBe(40_000);
    });

    it('returns 0 when the price is for a different asset', () => {
      expect(compute({ sideswapPrice: price({ asset: 'deadbeef' }) })).toBe(0);
    });

    it('returns 0 when the price direction does not match the pair', () => {
      expect(compute({ sideswapPrice: price({ send_bitcoins: false }) })).toBe(0);
    });

    it('returns 0 without a price', () => {
      expect(compute()).toBe(0);
    });

    it('returns 0 when the price carries a zero send_amount (division shield)', () => {
      expect(compute({ sideswapPrice: price({ send_amount: 0 }) })).toBe(0);
    });
  });

  describe('guards', () => {
    it('returns 0 for zero and negative deliver amounts', () => {
      const sideswapPrice = price();
      expect(compute({ deliverAmount: 0, sideswapPrice })).toBe(0);
      expect(compute({ deliverAmount: -1, sideswapPrice, serverStatus: status() })).toBe(0);
      expect(
        compute({
          deliverAsset: btc,
          receiveAsset: lbtc,
          deliverAmount: 0,
          serverStatus: status(),
        }),
      ).toBe(0);
    });

    it('returns 0 for pairs without a swap route', () => {
      expect(compute({ deliverAsset: btc, receiveAsset: usdt, serverStatus: status() })).toBe(0);
    });

    it('ignores a matching price stream for non-atomic, non-peg pairs (Lightning)', () => {
      // L-BTC -> Lightning resolves to the 'btc' counter-asset and sends bitcoins, so this
      // stream satisfies the pair match — only the swap-type gate keeps it from being priced.
      const sideswapPrice = price({ asset: AssetLiquidId.BTC });
      expect(compute({ receiveAsset: lightning, sideswapPrice })).toBe(0);
    });

    it('lets NaN through the guards on the atomic path (current behavior, documented)', () => {
      expect(Number.isNaN(compute({ deliverAmount: NaN, sideswapPrice: price() }))).toBe(true);
    });
  });
});
