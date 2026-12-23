/**
 * Swap fee breakdown.
 *
 * The economic identity below is the regression guard for the defect this module exists to kill:
 * a review card whose "Total Fees" header disagreed with the rows underneath it.
 */

import {
  buildCrossChainSendFees,
  buildSwapFeeBreakdown,
  crossChainSendFeesFromOrder,
  swapFeeBreakdownFromOrder,
} from '../../src/services/swap/swapFeeBreakdown';
import type { SwapFeeComponent } from '../../src/services/swap/swapFeeBreakdown';
import { SwapType, ServiceFeeType } from '../../src/services/swap/types';
import type { SwapQuote } from '../../src/services/swap/types';
import { SwapOrder as DbSwapOrder } from '../../src/services/database/models/SwapOrder';
import { Asset, AssetId } from '../../src/services/wallet/types';
import { PEG_FEE_CONFIG } from '../../src/services/swap/sideswap/SideSwapConfig';
import { LIQUID_DEFAULT_FEE_RATE } from '../../src/services/fee/constants';

const BTC = Asset.fromId(AssetId.BTC);
const LBTC = Asset.fromId(AssetId.LBTC);
const USDT = Asset.fromId(AssetId.USDT_LIQUID);

const quote = (over: Partial<SwapQuote> = {}): SwapQuote => ({
  id: 'quote-1',
  type: SwapType.PEG_IN,
  sendAsset: BTC,
  receiveAsset: LBTC,
  sendAmount: 20000,
  receiveAmount: 19680, // round((20000 − 300) × 0.999)
  exchangeRate: 1,
  networkFee: 0, // peg-in withholds one fee; it is all in serviceFee
  serviceFee: 320,
  minAmount: 10011,
  maxAmount: 100000000000,
  expiresAt: 0,
  ...over,
});

/** Peg-out mirror of the default quote: our Liquid deposit, SideSwap's Bitcoin payout. */
const pegOutQuote = (over: Partial<SwapQuote> = {}): SwapQuote =>
  quote({
    type: SwapType.PEG_OUT,
    sendAsset: LBTC,
    receiveAsset: BTC,
    networkFee: 282, // 141 vB × 2 Sat/vB
    serviceFee: 20,
    settlementFeeRate: 2,
    receiveAmount: 19698, // 20000 − 20 service − 282 settlement
    ...over,
  });

const of = (components: readonly SwapFeeComponent[], kind: SwapFeeComponent['kind']) =>
  components.find(component => component.kind === kind);

/** An executed peg-in as it is persisted: 10011 in, 9911 out, 459 paid on top to the miner. */
const pegInOrder = (over: Partial<DbSwapOrder> = {}): DbSwapOrder =>
  new DbSwapOrder({
    swapType: 'peg_in',
    fromAsset: AssetId.BTC,
    toAsset: AssetId.LBTC,
    depositAmount: '10011',
    settleAmount: '9911',
    depositNetworkFee: '459',
    serviceFeeType: ServiceFeeType.PERCENTAGE,
    serviceFeeValue: '0.1',
    ...over,
  });

describe('buildSwapFeeBreakdown', () => {
  it('totals every cost of the operation — outflow minus what arrives', () => {
    // What leaves the wallet is sendAmount + the deposit fee (it is paid on top, not out of
    // the amount); what arrives is receiveAmount. The difference IS the cost of the swap.
    const cases = [
      quote({ depositTxFee: { amount: 282, feeRate: 2 } }),
      pegOutQuote({ depositTxFee: { amount: 44, feeRate: LIQUID_DEFAULT_FEE_RATE } }),
      // Send Max resolves a smaller amount but the identity is unchanged.
      quote({ isSendAll: true, sendAmount: 19718, receiveAmount: 19399, serviceFee: 319 }),
      // Unmeasured deposit fee: the identity still holds over what is known.
      quote(),
      pegOutQuote(),
    ];

    for (const testCase of cases) {
      const { total } = buildSwapFeeBreakdown(testCase);
      const depositFee = testCase.depositTxFee?.amount ?? 0;
      expect(total).toBe(testCase.sendAmount + depositFee - testCase.receiveAmount);
    }
  });

  it('reports what left the wallet, so a screen never has to add the fee back', () => {
    // Measured peg-in: 10011 in, 100 withheld, 306 paid on top. Showing 10011 as "From" reads
    // as a 100 sat operation beside a fee card saying 406.
    const measured = quote({
      sendAmount: 10011,
      receiveAmount: 9701,
      serviceFee: 310,
      networkFee: 0,
      depositTxFee: { amount: 306, feeRate: 2 },
    });
    const fees = buildSwapFeeBreakdown(measured);
    expect(fees.sendAmount).toBe(10011);
    expect(fees.outflow).toBe(10317);
    // The identity a receipt is held to: what left, minus what arrived, is the total.
    expect(fees.outflow - measured.receiveAmount).toBe(fees.total);

    // Send Max needs no special case — sendAmount is already the resolved balance minus fee,
    // so adding the fee back lands on the balance.
    const sweep = buildSwapFeeBreakdown(
      quote({ isSendAll: true, sendAmount: 19718, depositTxFee: { amount: 282, feeRate: 2 } }),
    );
    expect(sweep.outflow).toBe(20000);

    // Nothing paid on top: an atomic swap, or a peg before its deposit fee is measured.
    expect(buildSwapFeeBreakdown(quote()).outflow).toBe(20000);
    expect(
      buildSwapFeeBreakdown(
        quote({ type: SwapType.ATOMIC_SWAP, sendAsset: USDT, serviceFee: 0, networkFee: 56 }),
      ).outflow,
    ).toBe(20000);
  });

  it('always equals the sum of the rows it renders', () => {
    const { components, total } = buildSwapFeeBreakdown(
      quote({ depositTxFee: { amount: 282, feeRate: 2 } }),
    );
    expect(total).toBe(components.reduce((sum, component) => sum + component.amount, 0));
    expect(total).toBe(602); // 320 peg-in fee + 282 bitcoin — no Liquid row on a peg-in
  });

  it('assigns the Bitcoin fee to the right side of a peg-in, and shows no Liquid row', () => {
    const { components } = buildSwapFeeBreakdown(
      quote({ depositTxFee: { amount: 282, feeRate: 2 } }),
    );
    const deposit = of(components, 'depositNetwork');

    expect(deposit).toMatchObject({ amount: 282, paidOnTop: true, rate: 2 });
    expect(deposit?.asset.isBTC()).toBe(true);
    // SideSwap withholds one fee on a peg-in, already carried by the service row. A second row
    // would be invention: the same 100 sats split as 90 or 0 depending only on the amount.
    expect(of(components, 'settlementNetwork')).toBeUndefined();
    expect(of(components, 'service')).toMatchObject({ amount: 320, paidOnTop: false });
  });

  it('mirrors the assignment on a peg-out instead of reusing the peg-in constants', () => {
    const { components } = buildSwapFeeBreakdown(
      pegOutQuote({ depositTxFee: { amount: 44, feeRate: LIQUID_DEFAULT_FEE_RATE } }),
    );
    const deposit = of(components, 'depositNetwork');
    const settlement = of(components, 'settlementNetwork');

    // The Liquid row is our own transaction here — never the peg-in flat fee.
    expect(deposit).toMatchObject({ amount: 44, paidOnTop: true });
    expect(deposit?.asset.isLBTC()).toBe(true);
    expect(deposit?.amount).not.toBe(PEG_FEE_CONFIG.PEG_IN_FIXED_FEE);

    expect(settlement).toMatchObject({ amount: 282, paidOnTop: false });
    expect(settlement?.asset.isBTC()).toBe(true);
    // Carried on the quote, so the row can only show the rate that produced the number.
    expect(settlement?.rate).toBe(2);
  });

  it('flags an unmeasured deposit fee instead of silently under-reporting', () => {
    const measured = buildSwapFeeBreakdown(quote({ depositTxFee: { amount: 282, feeRate: 2 } }));
    expect(measured.incomplete).toBe(false);

    const unmeasured = buildSwapFeeBreakdown(quote());
    expect(unmeasured.incomplete).toBe(true);
    expect(of(unmeasured.components, 'depositNetwork')).toBeUndefined();
    expect(unmeasured.total).toBe(320);
  });

  it('reconstructs a pending peg from the quoted payout', () => {
    // 10011 in, 9911 quoted out — the whole 100 withheld is the peg-in fee, and a peg-in has
    // no second component, so there is no Liquid row to render.
    const breakdown = swapFeeBreakdownFromOrder(pegInOrder());
    expect(breakdown?.total).toBe(559); // 459 deposit + 100 peg-in fee
    expect(of(breakdown!.components, 'service')?.amount).toBe(100);
    expect(of(breakdown!.components, 'settlementNetwork')).toBeUndefined();
  });

  it('switches to the real withholding once the payout lands', () => {
    // The receipt sits under the From/To amounts, so a total contradicting them is worse than
    // one that changes. Here SideSwap kept 300 where we quoted 100 — what happens the day
    // their new peg-in API raises the minimum under us.
    const settled = pegInOrder({ settleAmount: '9711', status: 'completed' });
    const breakdown = swapFeeBreakdownFromOrder(settled);

    expect(of(breakdown!.components, 'service')?.amount).toBe(300);
    expect(of(breakdown!.components, 'settlementNetwork')).toBeUndefined();

    // Wallet outflow − what arrived. The identity the review screen is held to, on facts.
    expect(breakdown?.total).toBe(10011 + 459 - 9711);
  });

  it('never lets the named cut exceed what was actually withheld', () => {
    // A payout larger than the quote (a rate move in the user's favour) must not produce a
    // negative settlement row.
    const generous = pegInOrder({ settleAmount: '10008' });
    const breakdown = swapFeeBreakdownFromOrder(generous);
    expect(of(breakdown!.components, 'service')?.amount).toBe(3);
    expect(breakdown?.total).toBe(462);
  });

  it('rebuilds an atomic swap from the fee it was charged, not the fee the tx cost', () => {
    // Measured: 2 USDt in, 3101 L-BTC out, 56 charged, 51 paid to the network. SideSwap
    // subtracts the 56 inside the quoted receive amount, so it cannot be recovered from the two
    // amounts the way a peg's withholding can — it is stored explicitly.
    const atomic = new DbSwapOrder({
      swapType: 'atomic_swap',
      fromAsset: AssetId.USDT_LIQUID,
      toAsset: AssetId.LBTC,
      depositAmount: '200000000',
      settleAmount: '3101',
      settleNetworkFee: '56',
      serviceFeeType: ServiceFeeType.PERCENTAGE,
      serviceFeeValue: '0',
    });
    const breakdown = swapFeeBreakdownFromOrder(atomic);
    expect(breakdown?.total).toBe(56);
    expect(breakdown?.totalAsset.isLBTC()).toBe(true);
    expect(of(breakdown!.components, 'settlementNetwork')?.amount).toBe(56);
    expect(of(breakdown!.components, 'service')).toBeUndefined();

    // Orders from before the charged fee was persisted fall back to the row's on-chain fee.
    expect(
      swapFeeBreakdownFromOrder(new DbSwapOrder({ ...atomic, settleNetworkFee: undefined })),
    ).toBeNull();
  });

  it('rebuilds a market atomic swap with FLAT server_fee plus settle network fee', () => {
    const market = new DbSwapOrder({
      swapType: 'atomic_swap',
      fromAsset: AssetId.LBTC,
      toAsset: AssetId.USDT_LIQUID,
      depositAmount: '100000',
      settleAmount: '90000000',
      settleNetworkFee: '34',
      serviceFeeType: ServiceFeeType.FLAT,
      serviceFeeValue: '12',
    });
    const breakdown = swapFeeBreakdownFromOrder(market);
    expect(of(breakdown!.components, 'settlementNetwork')?.amount).toBe(34);
    expect(of(breakdown!.components, 'service')?.amount).toBe(12);
    expect(of(breakdown!.components, 'service')?.asset.isLBTC()).toBe(true);
    expect(breakdown?.total).toBe(46);
    expect(breakdown?.totalAsset.isLBTC()).toBe(true);
    expect(breakdown?.pairPresentation?.total.primaryAsset.isLBTC()).toBe(true);
    expect(breakdown?.pairPresentation?.serviceFeeRate).toBeGreaterThan(0);
  });

  it('rebuilds market atomic fees as L-BTC even when the send asset is USDt', () => {
    const market = new DbSwapOrder({
      swapType: 'atomic_swap',
      fromAsset: AssetId.USDT_LIQUID,
      toAsset: AssetId.LBTC,
      depositAmount: '200000000',
      settleAmount: '3101',
      settleNetworkFee: '56',
      serviceFeeType: ServiceFeeType.FLAT,
      serviceFeeValue: '199',
    });
    const breakdown = swapFeeBreakdownFromOrder(market);
    expect(of(breakdown!.components, 'service')?.asset.isLBTC()).toBe(true);
    expect(of(breakdown!.components, 'settlementNetwork')?.asset.isLBTC()).toBe(true);
    expect(breakdown?.totalAsset.isLBTC()).toBe(true);
    expect(breakdown?.pairPresentation?.total.primaryAsset.isLBTC()).toBe(true);
  });

  it('denominates market atomic fees in fee asset, not sendAsset', () => {
    // USDt → L-BTC: server_fee/fixed_fee are L-BTC sats; labeling them as USDt showed dust.
    const breakdown = buildSwapFeeBreakdown(
      quote({
        type: SwapType.ATOMIC_SWAP,
        sendAsset: USDT,
        receiveAsset: LBTC,
        sendAmount: 200_000_000,
        receiveAmount: 3101,
        networkFee: 56,
        serviceFee: 199,
        serviceFeeAsset: LBTC,
        networkFeeAsset: LBTC,
      }),
    );
    expect(of(breakdown.components, 'service')).toMatchObject({ amount: 199 });
    expect(of(breakdown.components, 'service')?.asset.isLBTC()).toBe(true);
    expect(of(breakdown.components, 'settlementNetwork')?.asset.isLBTC()).toBe(true);
    expect(breakdown.total).toBe(255);
    expect(breakdown.totalAsset.isLBTC()).toBe(true);
  });

  it('coerces atomic service+network onto one fee asset when only networkFeeAsset is set', () => {
    // Without this, service defaulted to sendAsset (USDt) while network stayed L-BTC and the
    // total mixed denominations (Confirm showed dust USDt + L-sats).
    const breakdown = buildSwapFeeBreakdown(
      quote({
        type: SwapType.ATOMIC_SWAP,
        sendAsset: USDT,
        receiveAsset: LBTC,
        sendAmount: 760_000_000,
        receiveAmount: 9730,
        networkFee: 80,
        serviceFee: 20,
        networkFeeAsset: LBTC,
      }),
    );
    expect(of(breakdown.components, 'service')?.asset.isLBTC()).toBe(true);
    expect(of(breakdown.components, 'settlementNetwork')?.asset.isLBTC()).toBe(true);
    expect(breakdown.total).toBe(100);
    expect(breakdown.totalAsset.isLBTC()).toBe(true);
  });

  it('builds dual L-BTC↔USDt presentation for a market sell of L-BTC', () => {
    // 1 L-BTC → USDt at 100k: server_fee 200_000 sats + fixed_fee 80 sats.
    const breakdown = buildSwapFeeBreakdown(
      quote({
        type: SwapType.ATOMIC_SWAP,
        sendAsset: LBTC,
        receiveAsset: USDT,
        sendAmount: 100_000_000,
        receiveAmount: 9_979_992_000_000,
        networkFee: 80,
        serviceFee: 200_000,
        serviceFeeAsset: LBTC,
        networkFeeAsset: LBTC,
      }),
    );
    const pair = breakdown.pairPresentation!;
    expect(pair.serviceFeeRate).toBeCloseTo(0.002, 5);
    // Primary is the fee asset (L-BTC), not the receive asset.
    expect(pair.total.primaryAsset.isLBTC()).toBe(true);
    expect(pair.total.secondaryAsset.isUsdtLiquid()).toBe(true);
    expect(pair.total.primaryAmount).toBe(200_080);
    expect(pair.total.secondaryAmount).toBe(20_008_000_000);
    expect(pair.service?.primaryAmount).toBe(200_000);
    expect(pair.service?.secondaryAmount).toBe(20_000_000_000);
    expect(pair.network?.primaryAmount).toBe(80);
    expect(pair.network?.secondaryAmount).toBe(8_000_000);
  });

  it('builds dual presentation with L-BTC primary when receiving L-BTC', () => {
    // 100k USDt → L-BTC at 100k: receive is base − fees (0.99799920 L-BTC).
    const breakdown = buildSwapFeeBreakdown(
      quote({
        type: SwapType.ATOMIC_SWAP,
        sendAsset: USDT,
        receiveAsset: LBTC,
        sendAmount: 10_000_000_000_000,
        receiveAmount: 99_799_920,
        networkFee: 80,
        serviceFee: 200_000,
        serviceFeeAsset: LBTC,
        networkFeeAsset: LBTC,
      }),
    );
    const pair = breakdown.pairPresentation!;
    expect(pair.total.primaryAsset.isLBTC()).toBe(true);
    expect(pair.total.primaryAmount).toBe(200_080);
    expect(pair.total.secondaryAsset.isUsdtLiquid()).toBe(true);
    expect(pair.total.secondaryAmount).toBe(20_008_000_000); // 200.08 USDt
    expect(pair.serviceFeeRate).toBeCloseTo(0.002, 5);
  });

  it('builds dual presentation for L-BTC ↔ DePix when fees are in L-BTC', () => {
    const DEPIX = Asset.fromId(AssetId.DEPIX);
    const breakdown = buildSwapFeeBreakdown(
      quote({
        type: SwapType.ATOMIC_SWAP,
        sendAsset: LBTC,
        receiveAsset: DEPIX,
        sendAmount: 2_000,
        receiveAmount: 7_444_568,
        networkFee: 80,
        serviceFee: 10,
        serviceFeeAsset: LBTC,
        networkFeeAsset: LBTC,
      }),
    );
    const pair = breakdown.pairPresentation!;
    expect(pair.total.primaryAsset.isLBTC()).toBe(true);
    expect(pair.total.secondaryAsset.id).toBe(AssetId.DEPIX);
    expect(pair.total.primaryAmount).toBe(90);
    expect(pair.serviceFeeRate).toBeCloseTo(10 / 2_000, 5);
    expect(pair.service?.primaryAmount).toBe(10);
    expect(pair.network?.primaryAmount).toBe(80);
  });

  it('builds dual presentation for USDt ↔ DePix when fees are in USDt (issue #900)', () => {
    // USDt → DePix: fee_asset Base (USDt). deliver includes fees; receive is DePix.
    const DEPIX = Asset.fromId(AssetId.DEPIX);
    const breakdown = buildSwapFeeBreakdown(
      quote({
        type: SwapType.ATOMIC_SWAP,
        sendAsset: USDT,
        receiveAsset: DEPIX,
        sendAmount: 10_001_500_000, // 100.015 USDt (includes 0.015 fee)
        receiveAmount: 500_000_000_000, // 5000 DePix at ~50:1
        networkFee: 500_000,
        serviceFee: 1_000_000,
        serviceFeeAsset: USDT,
        networkFeeAsset: USDT,
      }),
    );
    expect(of(breakdown.components, 'service')?.asset.isUsdtLiquid()).toBe(true);
    expect(of(breakdown.components, 'settlementNetwork')?.asset.isUsdtLiquid()).toBe(true);
    expect(breakdown.total).toBe(1_500_000);
    expect(breakdown.totalAsset.isUsdtLiquid()).toBe(true);
    const pair = breakdown.pairPresentation!;
    expect(pair.total.primaryAsset.isUsdtLiquid()).toBe(true);
    expect(pair.total.secondaryAsset.id).toBe(AssetId.DEPIX);
    expect(pair.total.primaryAmount).toBe(1_500_000);
    // rate = receive / (send − totalFee) = 500e9 / 10e9 = 50 → secondary = 1.5e6 × 50
    expect(pair.total.secondaryAmount).toBe(75_000_000);
    expect(pair.serviceFeeRate).toBeCloseTo(1_000_000 / 10_001_500_000, 8);
  });

  it('takes the fee out of the leg that paid it for the pair price', () => {
    // 84 of the 2,000 L-Sats are fees.
    const sell = buildSwapFeeBreakdown(
      quote({
        type: SwapType.ATOMIC_SWAP,
        sendAsset: LBTC,
        receiveAsset: USDT,
        sendAmount: 2_000,
        receiveAmount: 124_281_458,
        networkFee: 80,
        serviceFee: 4,
        serviceFeeAsset: LBTC,
        networkFeeAsset: LBTC,
      }),
    );
    expect(sell.preFeeAmounts).toStrictEqual({ sendAmount: 1_916, receiveAmount: 124_281_458 });

    // Receiving L-BTC: the fee goes back on the receive leg.
    const buy = buildSwapFeeBreakdown(
      quote({
        type: SwapType.ATOMIC_SWAP,
        sendAsset: USDT,
        receiveAsset: LBTC,
        sendAmount: 10_000_000_000_000,
        receiveAmount: 99_799_920,
        networkFee: 80,
        serviceFee: 200_000,
        serviceFeeAsset: LBTC,
        networkFeeAsset: LBTC,
      }),
    );
    expect(buy.preFeeAmounts).toStrictEqual({
      sendAmount: 10_000_000_000_000,
      receiveAmount: 100_000_000,
    });

    expect(buildSwapFeeBreakdown(pegOutQuote()).preFeeAmounts).toBeUndefined();
    expect(
      buildSwapFeeBreakdown(
        quote({
          type: SwapType.ATOMIC_SWAP,
          sendAsset: LBTC,
          receiveAsset: USDT,
          sendAmount: 80,
          receiveAmount: 1,
          networkFee: 80,
          serviceFee: 0,
          networkFeeAsset: LBTC,
        }),
      ).preFeeAmounts,
    ).toBeUndefined();
  });

  it('declines to reconstruct what it cannot total', () => {
    // Restored wallets and Flutter-originated orders have no amounts to work from.
    expect(swapFeeBreakdownFromOrder(pegInOrder({ settleAmount: undefined }))).toBeNull();
    expect(swapFeeBreakdownFromOrder(pegInOrder({ swapType: 'atomic_swap' }))).toBeNull();
  });

  it('denominates the total in the asset its components are in, not the send asset', () => {
    // An atomic swap sends USDt and pays one L-BTC network fee. Naming the total by the send
    // asset rendered 56 L-sats as "0.00 000 056 USDt".
    const atomic = buildSwapFeeBreakdown(
      quote({
        type: SwapType.ATOMIC_SWAP,
        sendAsset: USDT,
        receiveAsset: LBTC,
        networkFee: 56,
        serviceFee: 0,
      }),
    );
    expect(atomic.total).toBe(56);
    expect(atomic.totalAsset.isLBTC()).toBe(true);

    // A peg mixes BTC and L-BTC components, which are interchangeable 1:1 — there the send
    // asset is the right denomination and stays it.
    const pegOut = buildSwapFeeBreakdown(
      pegOutQuote({ depositTxFee: { amount: 44, feeRate: LIQUID_DEFAULT_FEE_RATE } }),
    );
    expect(pegOut.totalAsset.isLBTC()).toBe(true);
    expect(buildSwapFeeBreakdown(quote()).totalAsset.isBTC()).toBe(true);
  });

  it('shows an atomic swap only the fee it actually has', () => {
    const { components, total, incomplete } = buildSwapFeeBreakdown(
      quote({
        type: SwapType.ATOMIC_SWAP,
        sendAsset: LBTC,
        receiveAsset: USDT,
        networkFee: 34,
        serviceFee: 0, // priced into the rate
      }),
    );

    // No Bitcoin row and no deposit row to wait for.
    expect(of(components, 'service')).toBeUndefined();
    expect(of(components, 'depositNetwork')).toBeUndefined();
    expect(components.every(component => component.asset.isLBTC())).toBe(true);
    expect(components.every(component => component.rate === undefined)).toBe(true);
    expect(total).toBe(34);
    expect(incomplete).toBe(false);
  });

  it.each([
    ['BTC -> L-USDt adds its BTC deposit fee to what leaves', BTC, USDT, BTC, 20150],
    ['L-USDt -> BTC pays its deposit in L-BTC, not out of the USDt', USDT, BTC, LBTC, 20000],
  ])('%s', (_, sendAsset, receiveAsset, feeAsset, outflow) => {
    const fees = buildSwapFeeBreakdown(
      quote({
        type: SwapType.CROSS_CHAIN_SWAP,
        sendAsset,
        receiveAsset,
        networkFee: 0,
        serviceFee: 0,
        includedFeePercent: 0.9,
        depositTxFee: { amount: 150, feeRate: 2 },
      }),
    );

    expect(fees.components).toEqual([
      expect.objectContaining({ kind: 'depositNetwork', amount: 150, asset: feeAsset }),
    ]);
    expect(fees.outflow).toBe(outflow);
    expect(fees.includedFeePercent).toBe(0.9);
  });
});

describe('buildCrossChainSendFees', () => {
  const CENT = 1_000_000;
  const SEND_NETWORK_FEE = 3_270_916;

  it.each([
    [
      'names the destination network fee the provider reports',
      { serviceFee: 187_200_512, networkFee: 124_777_800 },
      [
        { kind: 'provider', amount: 62 * CENT },
        { kind: 'destinationNetwork', amount: 125 * CENT },
        { kind: 'sendNetwork', amount: 3 * CENT },
      ],
    ],
    [
      'keeps one provider row when the provider reports no network fee',
      { serviceFee: 274_949_546, networkFee: 0 },
      [
        { kind: 'provider', amount: 275 * CENT },
        { kind: 'sendNetwork', amount: 3 * CENT },
      ],
    ],
    [
      'gives the spare cent to the row that lost most to rounding',
      { serviceFee: 186_970_000, networkFee: 124_480_000 },
      [
        { kind: 'provider', amount: 63 * CENT },
        { kind: 'destinationNetwork', amount: 124 * CENT },
        { kind: 'sendNetwork', amount: 3 * CENT },
      ],
    ],
  ])('%s', (_label, quoted, rows) => {
    const fees = buildCrossChainSendFees({
      ...quoted,
      sendNetworkFee: SEND_NETWORK_FEE,
      displayStep: CENT,
    });

    expect(fees.rows).toEqual(rows);
    expect(fees.total).toBe(fees.rows.reduce((sum, row) => sum + row.amount, 0));
  });
});

describe('crossChainSendFeesFromOrder', () => {
  const sendOrder = (over: Partial<DbSwapOrder> = {}): DbSwapOrder =>
    new DbSwapOrder({
      swapType: SwapType.CROSS_CHAIN_SWAP,
      fromAsset: AssetId.USDT_LIQUID,
      toAsset: AssetId.USDT_TRX,
      depositAmount: '5687000000',
      settleAmount: '5500000000',
      settleNetworkFee: '150000000',
      ...over,
    });

  it('splits deposit − settle into the provider cut and its destination network fee', () => {
    expect(crossChainSendFeesFromOrder(sendOrder())).toEqual({
      serviceFee: 187000000,
      networkFee: 150000000,
      feePercent: 0,
    });
  });

  it('skips the BTC pair, where deposit − settle is a conversion, not a fee', () => {
    expect(crossChainSendFeesFromOrder(sendOrder({ toAsset: AssetId.BTC }))).toBeNull();
  });

  it('returns null without a settle amount, so the screen keeps the network-fee card', () => {
    expect(crossChainSendFeesFromOrder(sendOrder({ settleAmount: undefined }))).toBeNull();
  });
});
