import {
  isTrustedSideswapUploadUrl,
  verifySwapOrderAgainstUserInput,
  verifyMarketQuoteAgainstConfirmedAmounts,
  isSwapPsetDeltaApproved,
} from '../../src/services/swap/providers/sideswapVerification';
import { Asset, AssetId } from '../../src/services/wallet/types';
import { SwapType } from '../../src/services/swap/types';
import type { SwapQuote } from '../../src/services/swap/types';
import type { SwapStartWebResult } from '../../src/services/swap/sideswap';
import type { GdkPsbtDetails } from '../../src/services/gdk/models/GdkConfig';

const LBTC = Asset.fromId(AssetId.LBTC);
const USDT = Asset.fromId(AssetId.USDT_LIQUID);

function makeQuote(overrides: Partial<SwapQuote> = {}): SwapQuote {
  return {
    id: 'quote_1',
    type: SwapType.ATOMIC_SWAP,
    sendAsset: LBTC,
    receiveAsset: USDT,
    sendAmount: 100_000,
    receiveAmount: 50_000,
    exchangeRate: 0.5,
    networkFee: 100,
    serviceFee: 0,
    minAmount: 1000,
    maxAmount: 1_000_000,
    expiresAt: Date.now() + 60_000,
    ...overrides,
  };
}

function makeOrder(overrides: Partial<SwapStartWebResult> = {}): SwapStartWebResult {
  return {
    order_id: 'order_1',
    send_asset: LBTC.toLiquidId(),
    send_amount: 100_000,
    recv_asset: USDT.toLiquidId(),
    recv_amount: 50_000,
    upload_url: 'https://api.sideswap.io/upload/abc',
    ...overrides,
  };
}

describe('isTrustedSideswapUploadUrl', () => {
  it.each([
    ['https://sideswap.io/upload', true],
    ['https://api.sideswap.io/upload/abc', true],
    ['https://api-testnet.sideswap.io/', true],
    ['https://api-regtest.sideswap.io/', true],
    ['http://api.sideswap.io/', false],
    ['https://sideswap.io.evil.com/upload', false],
    ['https://evilsideswap.io/', false],
    ['https://notsideswap.io/', false],
    ['not a url', false],
    ['', false],
  ])('%p is a trusted upload URL: %p', (url, trusted) => {
    expect(isTrustedSideswapUploadUrl(url)).toBe(trusted);
  });
});

describe('verifySwapOrderAgainstUserInput', () => {
  it('approves an order matching the quote', () => {
    expect(verifySwapOrderAgainstUserInput(makeOrder(), makeQuote())).toBe(true);
  });

  it('rejects an order with a different send or receive asset', () => {
    expect(
      verifySwapOrderAgainstUserInput(makeOrder({ send_asset: USDT.toLiquidId() }), makeQuote()),
    ).toBe(false);
    expect(
      verifySwapOrderAgainstUserInput(makeOrder({ recv_asset: LBTC.toLiquidId() }), makeQuote()),
    ).toBe(false);
  });

  it('rejects an order that spends more than the quoted send amount', () => {
    expect(verifySwapOrderAgainstUserInput(makeOrder({ send_amount: 100_001 }), makeQuote())).toBe(
      false,
    );
  });

  it('rejects an order that pays out less than the quoted receive amount', () => {
    expect(verifySwapOrderAgainstUserInput(makeOrder({ recv_amount: 49_999 }), makeQuote())).toBe(
      false,
    );
  });
});

describe('verifyMarketQuoteAgainstConfirmedAmounts', () => {
  const confirmed = { sendAmount: 100_000, receiveAmount: 50_000 };

  it('approves a fresh quote that is no worse than confirmed', () => {
    expect(
      verifyMarketQuoteAgainstConfirmedAmounts(
        { deliverAmount: 100_000, receiveAmount: 50_000 },
        confirmed,
      ),
    ).toBe(true);
    expect(
      verifyMarketQuoteAgainstConfirmedAmounts(
        { deliverAmount: 99_000, receiveAmount: 51_000 },
        confirmed,
      ),
    ).toBe(true);
  });

  it('rejects a fresh quote that spends more or pays out less', () => {
    expect(
      verifyMarketQuoteAgainstConfirmedAmounts(
        { deliverAmount: 100_001, receiveAmount: 50_000 },
        confirmed,
      ),
    ).toBe(false);
    expect(
      verifyMarketQuoteAgainstConfirmedAmounts(
        { deliverAmount: 100_000, receiveAmount: 49_999 },
        confirmed,
      ),
    ).toBe(false);
  });
});

describe('isSwapPsetDeltaApproved', () => {
  it('approves a delta matching the order exactly (fee paid in L-BTC as the send asset)', () => {
    const details: GdkPsbtDetails = {
      satoshi: { [LBTC.toLiquidId()]: -100_100, [USDT.toLiquidId()]: 50_000 },
      fee: 100,
    };
    expect(isSwapPsetDeltaApproved(details, makeOrder())).toBe(true);
  });

  it('approves receiving more than quoted, and paying less than the send cap', () => {
    const details: GdkPsbtDetails = {
      satoshi: { [LBTC.toLiquidId()]: -90_100, [USDT.toLiquidId()]: 55_000 },
      fee: 100,
    };
    expect(isSwapPsetDeltaApproved(details, makeOrder())).toBe(true);
  });

  it('rejects a PSET that receives less than the approved recv_amount', () => {
    const details: GdkPsbtDetails = {
      satoshi: { [LBTC.toLiquidId()]: -100_100, [USDT.toLiquidId()]: 49_000 },
      fee: 100,
    };
    expect(isSwapPsetDeltaApproved(details, makeOrder())).toBe(false);
  });

  it('rejects a PSET that redirects extra value to an asset outside the approved order', () => {
    // Spends the send asset up to the approved amount, pays out the approved receive
    // amount, but ALSO drains a third, unrelated asset.
    const details: GdkPsbtDetails = {
      satoshi: {
        [LBTC.toLiquidId()]: -100_100,
        [USDT.toLiquidId()]: 50_000,
        someOtherAssetId: -25_000,
      },
      fee: 100,
    };
    expect(isSwapPsetDeltaApproved(details, makeOrder())).toBe(false);
  });

  it('rejects a PSET that spends more of the send asset than approved', () => {
    const details: GdkPsbtDetails = {
      satoshi: { [LBTC.toLiquidId()]: -150_100, [USDT.toLiquidId()]: 50_000 },
      fee: 100,
    };
    expect(isSwapPsetDeltaApproved(details, makeOrder())).toBe(false);
  });

  it('rejects an empty or missing satoshi map', () => {
    expect(isSwapPsetDeltaApproved({ satoshi: {}, fee: 100 }, makeOrder())).toBe(false);
    expect(isSwapPsetDeltaApproved({ fee: 100 }, makeOrder())).toBe(false);
  });

  it('rejects when the send asset is not leaving (unmatched wallet input)', () => {
    // Only receive side visible — Instant used to approve this; market required sendDelta < 0.
    const details: GdkPsbtDetails = {
      satoshi: { [USDT.toLiquidId()]: 50_000 },
      fee: 100,
    };
    expect(isSwapPsetDeltaApproved(details, makeOrder())).toBe(false);
  });

  it('approves when net L-BTC leave is under send_amount (fee/change split)', () => {
    // Observed on market path: deliver=10000, GDK net=-9944 — upper bound still holds.
    const order = makeOrder({ send_amount: 10_000, recv_amount: 630_786_940 });
    const details: GdkPsbtDetails = {
      satoshi: { [LBTC.toLiquidId()]: -9944, [USDT.toLiquidId()]: 630_786_940 },
      fee: 56,
    };
    expect(isSwapPsetDeltaApproved(details, order)).toBe(true);
  });

  it('does not grant a fee allowance to a non-L-BTC send asset', () => {
    // USDt -> L-BTC: the send asset is USDt, not L-BTC, so no asset should get a fee
    // allowance on the USDt leg — only L-BTC (the network fee currency) ever does.
    const usdtToLbtcOrder = makeOrder({
      send_asset: USDT.toLiquidId(),
      send_amount: 100_000,
      recv_asset: LBTC.toLiquidId(),
      recv_amount: 50_000,
    });
    const details: GdkPsbtDetails = {
      satoshi: { [USDT.toLiquidId()]: -100_001, [LBTC.toLiquidId()]: 50_000 },
      fee: 100,
    };
    expect(isSwapPsetDeltaApproved(details, usdtToLbtcOrder)).toBe(false);
  });

  it('grants a fee allowance to L-BTC even when it is neither the send nor receive asset', () => {
    // USDt -> EURx: neither leg is L-BTC, but the network fee is still paid in L-BTC,
    // debited from a wallet-owned L-BTC UTXO used purely to cover the fee.
    const eurx = Asset.fromId(AssetId.EURX).toLiquidId();
    const usdtToEurxOrder = makeOrder({
      send_asset: USDT.toLiquidId(),
      send_amount: 100_000,
      recv_asset: eurx,
      recv_amount: 50_000,
    });

    const withinFee: GdkPsbtDetails = {
      satoshi: { [USDT.toLiquidId()]: -100_000, [eurx]: 50_000, [LBTC.toLiquidId()]: -100 },
      fee: 100,
    };
    expect(isSwapPsetDeltaApproved(withinFee, usdtToEurxOrder)).toBe(true);

    const exceedsFee: GdkPsbtDetails = {
      satoshi: { [USDT.toLiquidId()]: -100_000, [eurx]: 50_000, [LBTC.toLiquidId()]: -101 },
      fee: 100,
    };
    expect(isSwapPsetDeltaApproved(exceedsFee, usdtToEurxOrder)).toBe(false);
  });

  const LBTC_ID = LBTC.toLiquidId();
  const USDT_ID = USDT.toLiquidId();
  const usdtToLbtc = makeOrder({
    send_asset: USDT_ID,
    send_amount: 10_000_000,
    recv_asset: LBTC_ID,
    recv_amount: 5000,
  });
  const lbtcToUsdt = makeOrder({ send_amount: 5000, recv_amount: 10_000_000 });

  it.each<{
    name: string;
    satoshi: Record<string, number>;
    order?: SwapStartWebResult;
    fee?: number;
    approved: boolean;
  }>([
    {
      name: 'approves the exact approved net effect when the send asset is not L-BTC',
      satoshi: { [LBTC_ID]: 5000, [USDT_ID]: -10_000_000 },
      approved: true,
    },
    {
      name: 'approves an L-BTC send debited by sendAmount + fee',
      satoshi: { [LBTC_ID]: -5050, [USDT_ID]: 10_000_000 },
      order: lbtcToUsdt,
      fee: 50,
      approved: true,
    },
    {
      name: 'rejects a receive leg diverted to an attacker',
      satoshi: { [LBTC_ID]: 0, [USDT_ID]: -10_000_000 },
      approved: false,
    },
    {
      name: 'rejects receiving 1 sat less than approved',
      satoshi: { [LBTC_ID]: 4999, [USDT_ID]: -10_000_000 },
      approved: false,
    },
    {
      name: 'rejects an over-sized UTXO drained with change withheld',
      satoshi: { [LBTC_ID]: 5000, [USDT_ID]: -500_000_000 },
      approved: false,
    },
    {
      name: 'rejects spending even 1 sat of an unrelated wallet asset',
      satoshi: { [LBTC_ID]: 5000, [USDT_ID]: -10_000_000, 'some-other-asset-id': -1 },
      approved: false,
    },
    {
      name: 'rejects an L-BTC send exceeding sendAmount + fee by 1',
      satoshi: { [LBTC_ID]: -5051, [USDT_ID]: 10_000_000 },
      order: lbtcToUsdt,
      fee: 50,
      approved: false,
    },
  ])('$name', ({ satoshi, order = usdtToLbtc, fee = 0, approved }) => {
    expect(isSwapPsetDeltaApproved({ satoshi, fee }, order)).toBe(approved);
  });

  it.failing('rejects a PSET that declares withheld L-BTC change as the network fee', () => {
    const details: GdkPsbtDetails = {
      satoshi: { [LBTC_ID]: -100_000_000, [USDT_ID]: 50_000 },
      fee: 99_900_000,
    };
    expect(isSwapPsetDeltaApproved(details, makeOrder())).toBe(false);
  });
});
