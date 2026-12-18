/**
 * buildGhostSendTransaction — fiat-rate-snapshot threading.
 * A list-tapped ghost must keep the send-time currency + Value at Time from its
 * snapshot, not flip to the global rate (rate: null here == no global rate).
 */

// Keep native/service singletons out of the graph.
jest.mock('../../src/services/gdk/NativeGdk', () => ({}));
jest.mock('../../src/services/price/ExchangeRateService', () => ({
  exchangeRateService: { satoshiToFiat: jest.fn() },
}));

import {
  buildGhostSendTransaction,
  type BuildGhostSendParams,
} from '../../src/services/transactions/buildGhostSendTransaction';
import { formatValueAtTime } from '../../src/services/transactions/displayUtils';
import { exchangeRateService } from '../../src/services/price/ExchangeRateService';
import { Asset, AssetId } from '../../src/services/wallet/types';
import { CurrencyCode } from '../../src/services/utils/types';
import { DisplayUnit } from '../../src/services/utils/units';
import { THIN_SPACE } from '../../src/services/utils/format';
import { ExchangeRateSource, type ExchangeRateData } from '../../src/services/price/exchangeTypes';
import { forceLTRText } from '../../src/theme/rtl';

const svc = exchangeRateService as jest.Mocked<typeof exchangeRateService>;

const btc = Asset.fromId(AssetId.BTC);
const lbtc = Asset.fromId(AssetId.LBTC);
const usdt = Asset.fromId(AssetId.USDT_LIQUID);

const SATS_546_IN_BTC = `0.00${THIN_SPACE}000${THIN_SPACE}546`;
const SATS_746_IN_BTC = `0.00${THIN_SPACE}000${THIN_SPACE}746`;

const usdRate: ExchangeRateData = {
  rate: 50_000,
  currency: CurrencyCode.USD,
  currencySymbol: '$',
  source: ExchangeRateSource.KRAKEN,
  timestamp: 0,
};

describe('buildGhostSendTransaction — fiat rate snapshot', () => {
  it('keeps the snapshot currency + Value at Time even with no global rate', () => {
    // 0.001 L-BTC at €50,000/BTC → €50 frozen at send.
    const tx = buildGhostSendTransaction({
      txHash: 'abc',
      asset: lbtc,
      recipientAmount: 100_000,
      timestamp: 0,
      displayUnit: DisplayUnit.BTC,
      rate: null,
      fiatRateSnapshot: { rate: 50000, currency: CurrencyCode.EUR },
    });

    expect(tx.fiatRateSnapshot).toEqual({ rate: 50000, currency: CurrencyCode.EUR });
    expect(formatValueAtTime(tx)).toBe(forceLTRText('€50,00'));
  });

  it('has no execution currency or Value at Time without a snapshot', () => {
    const tx = buildGhostSendTransaction({
      txHash: 'abc',
      asset: lbtc,
      recipientAmount: 100_000,
      timestamp: 0,
      displayUnit: DisplayUnit.BTC,
      rate: null,
    });

    expect(tx.fiatRateSnapshot).toBeUndefined();
    expect(formatValueAtTime(tx)).toBeUndefined();
  });
});

describe('buildGhostSendTransaction — fee formatting', () => {
  beforeEach(() => {
    svc.satoshiToFiat.mockReset();
  });

  it('taxi (feeInAsset): fee formats against the sent asset with no fiat, even with a rate', () => {
    const tx = buildGhostSendTransaction({
      txHash: 'abc',
      asset: usdt,
      recipientAmount: 500_000_000, // 5 USDt
      timestamp: 0,
      displayUnit: DisplayUnit.BTC,
      rate: usdRate,
      feeAmount: 7_000_000, // 0.07 USDt
      feeInAsset: true,
    });

    expect(tx.feeAmount).toBe(7_000_000);
    expect(tx.feeFormatted).toContain('USDT');
    expect(tx.feeAmountFiat).toBeUndefined();
    expect(svc.satoshiToFiat).not.toHaveBeenCalled();
  });

  it('taxi (feeInAsset): outflow includes the fee, recipient gets stays fee-exclusive', () => {
    const tx = buildGhostSendTransaction({
      txHash: 'abc',
      asset: usdt,
      recipientAmount: 500_000_000,
      timestamp: 0,
      displayUnit: DisplayUnit.BTC,
      rate: usdRate,
      feeAmount: 7_000_000,
      feeInAsset: true,
    });

    expect(tx.amount).toBe(-507_000_000);
    expect(tx.recipientGetsAmount).toBe(500_000_000);
    expect(tx.recipientGetsFormatted).toBeDefined();
    expect(tx.recipientGetsTicker).toBeDefined();
  });

  it('cross-chain: outflow is the deposit plus the taxi fee, recipient gets stays the typed amount', () => {
    const tx = buildGhostSendTransaction({
      txHash: 'abc',
      asset: Asset.fromId(AssetId.USDT_TRX),
      recipientAmount: 2_600_000_000,
      sentAmount: 2_840_000_000,
      timestamp: 0,
      displayUnit: DisplayUnit.BTC,
      rate: null,
      feeAmount: 7_000_000,
      feeInAsset: true,
    });

    expect(tx.amount).toBe(-2_847_000_000);
    expect(tx.recipientGetsAmount).toBe(2_600_000_000);
  });

  it('native fee: fee formats against L-BTC and gets a fiat conversion', () => {
    svc.satoshiToFiat.mockReturnValue(0.16);

    const tx = buildGhostSendTransaction({
      txHash: 'abc',
      asset: lbtc,
      recipientAmount: 100_000,
      timestamp: 0,
      displayUnit: DisplayUnit.BTC,
      rate: usdRate,
      feeAmount: 320,
    });

    // The L-BTC network fee is paid from the same balance as the send, so the header
    // outflow includes it; recipientGetsAmount stays the full amount the recipient gets.
    expect(tx.amount).toBe(-100_320);
    expect(tx.feeFormatted).toContain('L-BTC');
    expect(svc.satoshiToFiat).toHaveBeenCalledWith(320);
    expect(tx.feeAmountFiat).toBe(forceLTRText('$0.16'));
    expect(tx.recipientGetsAmount).toBe(100_000);
  });

  it('explicit overrides win over computed fee strings', () => {
    const tx = buildGhostSendTransaction({
      txHash: 'abc',
      asset: usdt,
      recipientAmount: 500_000_000,
      timestamp: 0,
      displayUnit: DisplayUnit.BTC,
      rate: usdRate,
      feeAmount: 7_000_000,
      feeInAsset: true,
      feeFormatted: '0.07 USDT (frozen)',
      feeAmountFiat: '$0.07 (frozen)',
    });

    expect(tx.feeFormatted).toBe('0.07 USDT (frozen)');
    expect(tx.feeAmountFiat).toBe('$0.07 (frozen)');
  });
});

// Render "Recipient gets" immediately from the ghost, using the unit selected for the send.
describe('buildGhostSendTransaction — recipient gets', () => {
  const onChainSend = (over: Partial<BuildGhostSendParams> = {}) =>
    buildGhostSendTransaction({
      txHash: 'abc',
      asset: btc,
      recipientAmount: 546,
      timestamp: 0,
      displayUnit: DisplayUnit.Sats,
      rate: null,
      feeAmount: 200,
      ...over,
    });

  it('includes the fee in the header outflow for a plain BTC send', () => {
    const tx = onChainSend();

    // Header outflow is amount + fee (546 + 200), matching GDK's fee-inclusive wallet delta;
    // recipientGetsAmount stays fee-exclusive.
    expect(tx.amount).toBe(-746);
    expect(tx.recipientGetsAmount).toBe(546);
    expect(tx.recipientGetsFormatted).toBe(forceLTRText('546'));
    expect(tx.recipientGetsTicker).toBe('Sats');
  });

  it('formats in the unit passed in, not the global one', () => {
    // The receipt passes the unit the send was entered in — its header and this row must agree.
    const inBtc = onChainSend({ displayUnit: DisplayUnit.BTC });

    expect(inBtc.amountFormatted).toBe(forceLTRText(`-${SATS_746_IN_BTC}`));
    expect(inBtc.recipientGetsFormatted).toBe(forceLTRText(SATS_546_IN_BTC));
    expect(inBtc.recipientGetsTicker).toBe('BTC');
  });

  it('records the unit it formatted in, so copying can’t revert to the global one', () => {
    expect(onChainSend().recipientGetsDisplayUnit).toBe(DisplayUnit.Sats);
    expect(onChainSend({ displayUnit: DisplayUnit.BTC }).recipientGetsDisplayUnit).toBe(
      DisplayUnit.BTC,
    );
    // No row rendered → nothing to copy, so no unit to pin.
    expect(onChainSend({ feeAmount: undefined }).recipientGetsDisplayUnit).toBeUndefined();
  });

  it('adds a Lightning send’s fees to the invoice it delivered, matching history', () => {
    const tx = onChainSend({
      asset: Asset.fromId(AssetId.LIGHTNING),
      recipientAmount: 1_242,
      feeAmount: 55,
    });

    expect(tx.amount).toBe(-1_297);
    expect(tx.recipientGetsAmount).toBe(1_242);
    expect(tx.recipientGetsFormatted).toBe(forceLTRText('1,242'));
  });

  it('is omitted without a fee, matching mapTransaction’s live gate', () => {
    const tx = onChainSend({ feeAmount: undefined });

    expect(tx.recipientGetsFormatted).toBeUndefined();
    expect(tx.recipientGetsTicker).toBeUndefined();
  });
});
