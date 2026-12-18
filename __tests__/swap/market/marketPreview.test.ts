import {
  computeTakerAmounts,
  toBaseRelativeTradeDir,
} from '../../../src/services/swap/sideswap/market/computeTakerAmounts';
import { parseQuoteStatus } from '../../../src/services/swap/sideswap/market/MarketTypes';
import { resolveMarket } from '../../../src/services/swap/sideswap/market/resolveMarket';
import { Asset, AssetId, AssetLiquidId } from '../../../src/services/wallet/types';
import type { MarketInfo } from '../../../src/services/swap/sideswap/market/MarketTypes';

describe('toBaseRelativeTradeDir', () => {
  it('leaves Base asset_type unchanged', () => {
    expect(toBaseRelativeTradeDir('Sell', 'Base')).toBe('Sell');
    expect(toBaseRelativeTradeDir('Buy', 'Base')).toBe('Buy');
  });

  it('flips Quote asset_type (sell quote = buy base)', () => {
    expect(toBaseRelativeTradeDir('Sell', 'Quote')).toBe('Buy');
    expect(toBaseRelativeTradeDir('Buy', 'Quote')).toBe('Sell');
  });
});

describe('computeTakerAmounts', () => {
  // Docs example: sell Base, fee Base — deliver = base + total_fee, receive = quote_amount
  it('matches SideSwap docs example (Sell Base + Base fee)', () => {
    const result = computeTakerAmounts(
      'Sell',
      'Base',
      {
        base_amount: 99721,
        quote_amount: 10121681500,
        server_fee: 199,
        fixed_fee: 80,
      },
      'Base',
    );
    expect(result.totalFee).toBe(279);
    expect(result.deliverAmount).toBe(100000);
    expect(result.receiveAmount).toBe(10121681500);
  });

  it('Sell Base + Quote fee: deliver base, receive quote minus fee', () => {
    const result = computeTakerAmounts(
      'Sell',
      'Quote',
      {
        base_amount: 100000,
        quote_amount: 1_000_000,
        server_fee: 100,
        fixed_fee: 50,
      },
      'Base',
    );
    expect(result.deliverAmount).toBe(100000);
    expect(result.receiveAmount).toBe(999_850);
  });

  it('Buy Base + Base fee: deliver quote, receive base minus fee', () => {
    const result = computeTakerAmounts(
      'Buy',
      'Base',
      {
        base_amount: 100000,
        quote_amount: 50_000_000,
        server_fee: 200,
        fixed_fee: 80,
      },
      'Base',
    );
    expect(result.deliverAmount).toBe(50_000_000);
    expect(result.receiveAmount).toBe(99720);
  });

  it('Buy Base + Quote fee: deliver quote + fee, receive base', () => {
    const result = computeTakerAmounts(
      'Buy',
      'Quote',
      {
        base_amount: 100000,
        quote_amount: 50_000_000,
        server_fee: 200,
        fixed_fee: 80,
      },
      'Base',
    );
    expect(result.deliverAmount).toBe(50_000_280);
    expect(result.receiveAmount).toBe(100000);
  });

  // USDt → L-BTC: request is Sell Quote; docs table uses Buy (buy base with quote).
  it('Sell Quote + Base fee (USDt→L-BTC): deliver quote, receive base minus fee', () => {
    const result = computeTakerAmounts(
      'Sell',
      'Base',
      {
        base_amount: 13_904,
        quote_amount: 1_000_000_000,
        server_fee: 27,
        fixed_fee: 80,
      },
      'Quote',
    );
    expect(result.totalFee).toBe(107);
    expect(result.deliverAmount).toBe(1_000_000_000);
    expect(result.receiveAmount).toBe(13_797);
  });

  it('Sell Quote + Quote fee: deliver quote + fee, receive base', () => {
    const result = computeTakerAmounts(
      'Sell',
      'Quote',
      {
        base_amount: 100_000,
        quote_amount: 50_000_000,
        server_fee: 200,
        fixed_fee: 80,
      },
      'Quote',
    );
    expect(result.deliverAmount).toBe(50_000_280);
    expect(result.receiveAmount).toBe(100_000);
  });
});

describe('parseQuoteStatus', () => {
  it('parses Success', () => {
    const parsed = parseQuoteStatus({
      Success: {
        quote_id: 1,
        base_amount: 10,
        quote_amount: 20,
        server_fee: 1,
        fixed_fee: 2,
        ttl: 30000,
      },
    });
    expect(parsed.kind).toBe('Success');
    if (parsed.kind === 'Success') {
      expect(parsed.data.quote_id).toBe(1);
    }
  });

  it('parses LowBalance', () => {
    const parsed = parseQuoteStatus({
      LowBalance: {
        available: 0,
        base_amount: 10,
        quote_amount: 20,
        server_fee: 1,
        fixed_fee: 2,
      },
    });
    expect(parsed.kind).toBe('LowBalance');
  });

  it('parses Error', () => {
    const parsed = parseQuoteStatus({
      Error: { error_msg: 'No matching orders' },
    });
    expect(parsed.kind).toBe('Error');
    if (parsed.kind === 'Error') {
      expect(parsed.data.error_msg).toBe('No matching orders');
    }
  });
});

describe('resolveMarket', () => {
  const lbtcUsdt: MarketInfo = {
    asset_pair: {
      base: AssetLiquidId.LBTC,
      quote: AssetLiquidId.USDt,
    },
    fee_asset: 'Base',
    type: 'Stablecoin',
  };

  const ampMarket: MarketInfo = {
    asset_pair: {
      base: 'amp-asset',
      quote: AssetLiquidId.LBTC,
    },
    fee_asset: 'Quote',
    type: 'Amp',
  };

  const depixLbtc: MarketInfo = {
    asset_pair: {
      base: AssetLiquidId.DePix,
      quote: AssetLiquidId.LBTC,
    },
    fee_asset: 'Quote',
    type: 'Amp',
  };

  const eurxLbtc: MarketInfo = {
    asset_pair: {
      base: AssetLiquidId.LBTC,
      quote: AssetLiquidId.EURx,
    },
    fee_asset: 'Base',
    type: 'Token',
  };

  it('resolves L-BTC → USDt as Sell Base', () => {
    const resolved = resolveMarket(
      [ampMarket, lbtcUsdt],
      Asset.fromId(AssetId.LBTC),
      Asset.fromId(AssetId.USDT_LIQUID),
    );
    expect(resolved.assetType).toBe('Base');
    expect(resolved.tradeDir).toBe('Sell');
    expect(resolved.feeAsset).toBe('Base');
  });

  it('resolves USDt → L-BTC as Sell Quote', () => {
    const resolved = resolveMarket(
      [lbtcUsdt],
      Asset.fromId(AssetId.USDT_LIQUID),
      Asset.fromId(AssetId.LBTC),
    );
    expect(resolved.assetType).toBe('Quote');
    expect(resolved.tradeDir).toBe('Sell');
  });

  it('Sell Quote + Base fee maps to Buy-Base deliver/receive (end-to-end with resolve)', () => {
    const resolved = resolveMarket(
      [lbtcUsdt],
      Asset.fromId(AssetId.USDT_LIQUID),
      Asset.fromId(AssetId.LBTC),
    );
    const amounts = computeTakerAmounts(
      resolved.tradeDir,
      resolved.feeAsset,
      {
        base_amount: 13_904,
        quote_amount: 1_000_000_000,
        server_fee: 27,
        fixed_fee: 80,
      },
      resolved.assetType,
    );
    // User typed ~10 USDt; deliver stays in USDt, receive is L-BTC sats.
    expect(amounts.deliverAmount).toBe(1_000_000_000);
    expect(amounts.receiveAmount).toBe(13_797);
  });

  it('resolves L-BTC → DEPIX via Amp market', () => {
    const resolved = resolveMarket(
      [depixLbtc],
      Asset.fromId(AssetId.LBTC),
      Asset.fromId(AssetId.DEPIX),
    );
    expect(resolved.market.type).toBe('Amp');
    expect(resolved.assetType).toBe('Quote');
    expect(resolved.tradeDir).toBe('Sell');
    expect(resolved.feeAsset).toBe('Quote');
  });

  it('resolves DEPIX → L-BTC via Amp market', () => {
    const resolved = resolveMarket(
      [depixLbtc],
      Asset.fromId(AssetId.DEPIX),
      Asset.fromId(AssetId.LBTC),
    );
    expect(resolved.assetType).toBe('Base');
    expect(resolved.tradeDir).toBe('Sell');
  });

  it('resolves L-BTC → EURX via Token market', () => {
    const resolved = resolveMarket(
      [eurxLbtc],
      Asset.fromId(AssetId.LBTC),
      Asset.fromId(AssetId.EURX),
    );
    expect(resolved.market.type).toBe('Token');
    expect(resolved.assetType).toBe('Base');
    expect(resolved.tradeDir).toBe('Sell');
  });

  const usdtDepix: MarketInfo = {
    asset_pair: {
      base: AssetLiquidId.USDt,
      quote: AssetLiquidId.DePix,
    },
    fee_asset: 'Base',
    type: 'Stablecoin',
  };

  it('resolves USDt → DePix as Sell Base (fee in USDt)', () => {
    const resolved = resolveMarket(
      [usdtDepix],
      Asset.fromId(AssetId.USDT_LIQUID),
      Asset.fromId(AssetId.DEPIX),
    );
    expect(resolved.market.type).toBe('Stablecoin');
    expect(resolved.assetType).toBe('Base');
    expect(resolved.tradeDir).toBe('Sell');
    expect(resolved.feeAsset).toBe('Base');
  });

  it('resolves DePix → USDt as Sell Quote (fee in USDt)', () => {
    const resolved = resolveMarket(
      [usdtDepix],
      Asset.fromId(AssetId.DEPIX),
      Asset.fromId(AssetId.USDT_LIQUID),
    );
    expect(resolved.market.type).toBe('Stablecoin');
    expect(resolved.assetType).toBe('Quote');
    expect(resolved.tradeDir).toBe('Sell');
    expect(resolved.feeAsset).toBe('Base');
  });

  it('DePix → USDt Buy-Base + Base fee deducts fee from received USDt', () => {
    const resolved = resolveMarket(
      [usdtDepix],
      Asset.fromId(AssetId.DEPIX),
      Asset.fromId(AssetId.USDT_LIQUID),
    );
    const amounts = computeTakerAmounts(
      resolved.tradeDir,
      resolved.feeAsset,
      {
        base_amount: 10_000_000_000,
        quote_amount: 50_000_000_000,
        server_fee: 1_000_000,
        fixed_fee: 500_000,
      },
      resolved.assetType,
    );
    expect(amounts.deliverAmount).toBe(50_000_000_000);
    expect(amounts.receiveAmount).toBe(9_998_500_000);
    expect(amounts.totalFee).toBe(1_500_000);
  });

  it('prefers Stablecoin when multiple markets match the same pair', () => {
    const stablecoinDuplicate: MarketInfo = {
      ...lbtcUsdt,
      fee_asset: 'Quote',
    };
    const ampDuplicate: MarketInfo = {
      asset_pair: lbtcUsdt.asset_pair,
      fee_asset: 'Base',
      type: 'Amp',
    };
    const resolved = resolveMarket(
      [ampDuplicate, stablecoinDuplicate],
      Asset.fromId(AssetId.LBTC),
      Asset.fromId(AssetId.USDT_LIQUID),
    );
    expect(resolved.market.type).toBe('Stablecoin');
    expect(resolved.feeAsset).toBe('Quote');
  });

  it('throws when no market matches the pair', () => {
    expect(() =>
      resolveMarket([ampMarket], Asset.fromId(AssetId.LBTC), Asset.fromId(AssetId.USDT_LIQUID)),
    ).toThrow(/No market for/);
  });
});
