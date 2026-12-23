import {
  feeForRate,
  defaultSendFeeRate,
  resolveSendFeeQuote,
  withTaxiOption,
  applyFeeChoice,
  reconcileChoice,
  deriveRecipientAmount,
  sendFeeCard,
} from '../../src/services/fee/sendFee';
import type {
  GdkFeeEstimate,
  SendFeeCard,
  SendFeeOption,
  SendFeeQuote,
  SendFeeQuoteInputs,
  TaxiWait,
} from '../../src/services/fee/sendFee';
import { TransactionPriority } from '../../src/services/fee/types';
import {
  ESTIMATED_BITCOIN_SEND_VSIZE,
  LIQUID_DEFAULT_FEE_RATE,
} from '../../src/services/fee/constants';
import { GdkError } from '../../src/services/gdk/errors';
import { Asset, AssetId } from '../../src/services/wallet/types';

const btc = Asset.fromId(AssetId.BTC);
const lbtc = Asset.fromId(AssetId.LBTC);
const usdt = Asset.fromId(AssetId.USDT_LIQUID);

const gdk = (fee: number, vsize: number, sendAmount = 0): GdkFeeEstimate => ({
  fee,
  vsize,
  sendAmount,
});

const RATES = {
  [TransactionPriority.ECONOMY]: 12,
  [TransactionPriority.STANDARD]: 12,
  [TransactionPriority.PRIORITY]: 20,
  minimum: 3,
};

/** Estimated L-BTC fee used whenever GDK has no answer (44 sats at 0.1 Sat/vB). */
const FALLBACK_FEE = 44;

const STANDARD = { kind: 'tier', priority: TransactionPriority.STANDARD } as const;
const PRIORITY = { kind: 'tier', priority: TransactionPriority.PRIORITY } as const;

const inputs = (overrides: Partial<SendFeeQuoteInputs> = {}): SendFeeQuoteInputs => ({
  asset: lbtc,
  sendAll: false,
  amount: 1_000,
  gdkEstimate: null,
  gdkError: null,
  rates: null,
  taxiFee: null,
  networkFeeAssetBalance: 0,
  assetBalance: 0,
  ...overrides,
});

const taxiOf = (quote: SendFeeQuote): SendFeeOption | undefined =>
  quote.options.find(option => option.choice.kind === 'taxi');

const bitcoin = (overrides: Partial<SendFeeQuoteInputs> = {}) =>
  resolveSendFeeQuote(
    inputs({
      asset: btc,
      rates: RATES,
      gdkEstimate: gdk(77, 141),
      networkFeeAssetBalance: 1_000_000,
      ...overrides,
    }),
  );

describe('feeForRate', () => {
  it('always rounds up, never to the nearest: an under-paid fee will not confirm', () => {
    expect(feeForRate(1.2, 141)).toBe(170); // 169.2
    expect(feeForRate(12, 141)).toBe(1_692);
  });
});

describe('defaultSendFeeRate', () => {
  it('BTC with rates -> the Standard tier rate', () => {
    const rates = {
      [TransactionPriority.ECONOMY]: 5,
      [TransactionPriority.STANDARD]: 5,
      [TransactionPriority.PRIORITY]: 8,
      minimum: 1,
    };
    expect(defaultSendFeeRate(Asset.fromId(AssetId.BTC), rates)).toBe(5);
  });

  it('BTC without rates -> BITCOIN_MIN_FEE_RATE', () => {
    expect(defaultSendFeeRate(Asset.fromId(AssetId.BTC), null)).toBe(1);
  });

  it('Liquid -> LIQUID_DEFAULT_FEE_RATE regardless of rates', () => {
    const rates = {
      [TransactionPriority.ECONOMY]: 5,
      [TransactionPriority.STANDARD]: 5,
      [TransactionPriority.PRIORITY]: 8,
      minimum: 1,
    };
    expect(defaultSendFeeRate(Asset.fromId(AssetId.LBTC), rates)).toBe(0.1);
    expect(defaultSendFeeRate(Asset.fromId(AssetId.LBTC), null)).toBe(0.1);
    expect(defaultSendFeeRate(Asset.fromId(AssetId.USDT_LIQUID), rates)).toBe(0.1);
    expect(defaultSendFeeRate(Asset.fromId(AssetId.USDT_LIQUID), null)).toBe(0.1);
  });
});

describe('resolveSendFeeQuote: Bitcoin', () => {
  it('prices both tiers from one vsize with feeAssetId BTC', () => {
    const quote = bitcoin();

    expect(quote.vsize).toBe(141);
    expect(quote.options).toHaveLength(2);
    expect(quote.options[0]).toMatchObject({
      choice: STANDARD,
      feeAssetId: AssetId.BTC,
      feeAmount: 1_692,
      isEnabled: true,
      build: 'gdk',
      feeRate: 12,
    });
    expect(quote.options[1]).toMatchObject({
      choice: PRIORITY,
      feeAmount: 2_820,
      isEnabled: true,
      feeRate: 20,
    });
    expect(quote.defaultChoice).toEqual(STANDARD);
    expect(quote.error).toBeNull();
  });

  it('offers a tier only when amount + fee fits the balance; a sweep needs the fee alone', () => {
    const choices = (sendAll: boolean) =>
      bitcoin({ sendAll, networkFeeAssetBalance: 3_000 }).options.map(option => option.choice);

    expect(choices(false)).toEqual([STANDARD]); // 1 000 + 2 820 > 3 000
    expect(choices(true)).toEqual([STANDARD, PRIORITY]);
  });

  it("drops Priority when its rate equals Standard's", () => {
    const quote = bitcoin({
      rates: {
        [TransactionPriority.ECONOMY]: 12,
        [TransactionPriority.STANDARD]: 12,
        [TransactionPriority.PRIORITY]: 12,
        minimum: 1,
      },
    });

    expect(quote.options.map(option => option.choice)).toEqual([STANDARD]);
  });

  it.each([
    ['a send', false, 2_000], // 1 000 + 423 at 3 Sat/vB fits
    ['a sweep', true, 500],
  ])(
    'no tier fits %s but the minimum rate does -> no error, only a custom rate',
    (_case, sendAll, balance) => {
      const quote = bitcoin({ sendAll, networkFeeAssetBalance: balance });

      expect(quote.options).toEqual([]);
      expect(quote.defaultChoice).toBeNull();
      expect(quote.minCustomFeeRate).toBe(3);
      expect(quote.error).toBeNull();
      expect(applyFeeChoice(quote, { kind: 'custom', feeRate: 3 })?.isEnabled).toBe(true);
    },
  );

  it('not even the minimum rate fits -> insufficientFee, required = amount + minimum-rate fee', () => {
    const quote = bitcoin({ networkFeeAssetBalance: 1_422 });

    expect(quote.options).toEqual([]);
    expect(quote.defaultChoice).toBeNull();
    expect(quote.error).toEqual({
      kind: 'insufficientFee',
      feeAssetId: AssetId.BTC,
      balance: 1_422,
      required: 1_423,
      requiredIsEstimate: false,
    });
    expect(bitcoin({ networkFeeAssetBalance: 1_423 }).error).toBeNull();
    expect(bitcoin({ sendAll: true, networkFeeAssetBalance: 100 }).error).toMatchObject({
      required: 423,
    });
  });

  it('a tier cheaper than the minimum custom rate sets required', () => {
    const rates = {
      [TransactionPriority.ECONOMY]: 2,
      [TransactionPriority.STANDARD]: 2,
      [TransactionPriority.PRIORITY]: 5,
      minimum: 4,
    };

    expect(bitcoin({ rates, networkFeeAssetBalance: 1_200 }).error).toMatchObject({
      required: 1_282, // 1 000 + Standard 2 x 141, below the minimum rate's 564
    });
  });

  it('GDK cannot size an unaffordable send -> insufficientFee at the minimum rate and the typical vsize', () => {
    const estimated = 1_000 + RATES.minimum * ESTIMATED_BITCOIN_SEND_VSIZE;
    const short = (networkFeeAssetBalance: number) =>
      bitcoin({
        gdkEstimate: null,
        gdkError: new GdkError('id_insufficient_funds'),
        networkFeeAssetBalance,
      });

    expect(short(1_400).minCustomFeeRate).toBeNull();
    expect(short(1_400).error).toEqual({
      kind: 'insufficientFee',
      feeAssetId: AssetId.BTC,
      balance: 1_400,
      required: estimated,
      requiredIsEstimate: true,
    });
    // Zero balance: the dry run is skipped.
    expect(bitcoin({ gdkEstimate: null, networkFeeAssetBalance: 0 }).error).toMatchObject({
      kind: 'insufficientFee',
      required: estimated,
    });
    // GDK's refusal wins over an estimate within the balance, which cannot name the shortfall.
    expect(short(estimated).options).toEqual([]);
    expect(short(estimated).error).toMatchObject({ kind: 'insufficientFee', required: null });
  });

  it('no usable estimate -> estimateFailed with empty options', () => {
    const zeroVsize = bitcoin({ gdkEstimate: gdk(77, 0) });

    expect(zeroVsize.vsize).toBeNull();
    expect(zeroVsize.options).toEqual([]);
    expect(zeroVsize.error).toMatchObject({ kind: 'estimateFailed' });

    const cause = new Error('GDK session lost');
    expect(bitcoin({ gdkEstimate: null, gdkError: cause }).error).toEqual({
      kind: 'estimateFailed',
      cause,
    });
  });

  it('no fee rates -> estimateFailed with empty options and no custom rate', () => {
    const quote = bitcoin({ rates: null });

    expect(quote.options).toEqual([]);
    expect(quote.minCustomFeeRate).toBeNull();
    expect(quote.error).toMatchObject({ kind: 'estimateFailed' });
  });

  it('sweepTotal = swept output + fee = the whole balance', () => {
    // The figures a real Bitcoin sweep produced: 37 166 out, 855 sats of fee, 38 021 spendable.
    const quote = bitcoin({
      sendAll: true,
      amount: 37_166,
      gdkEstimate: gdk(855, 855, 37_166),
      networkFeeAssetBalance: 38_021,
    });

    expect(quote.sweepTotal).toBe(38_021);
  });

  it('floors a custom rate at the network minimum', () => {
    expect(bitcoin().minCustomFeeRate).toBe(3);
  });
});

describe('resolveSendFeeQuote: Liquid', () => {
  const TAXI_FEE = 4_400_000;

  it('uses the real GDK fee and enables L-BTC when the balance covers it', () => {
    const quote = resolveSendFeeQuote(
      inputs({ gdkEstimate: gdk(34, 200), networkFeeAssetBalance: 1_000 }),
    );

    expect(quote.options).toHaveLength(1);
    expect(quote.options[0]).toMatchObject({
      choice: { kind: 'lbtc' },
      feeAssetId: AssetId.LBTC,
      feeAmount: 34,
      isEnabled: true,
      build: 'gdk',
      feeRate: LIQUID_DEFAULT_FEE_RATE,
    });
    expect(quote.defaultChoice).toEqual({ kind: 'lbtc' });
    expect(quote.minCustomFeeRate).toBeNull();
    expect(quote.error).toBeNull();
  });

  it('offers Taxi with a disabled L-BTC tile when the wallet has no L-BTC (#500)', () => {
    const quote = resolveSendFeeQuote(
      inputs({
        asset: usdt,
        sendAll: true,
        amount: 10_000_000,
        gdkEstimate: null, // no L-BTC to fund a GDK estimate — the call is skipped
        networkFeeAssetBalance: 0,
        taxiFee: TAXI_FEE,
        assetBalance: 10_000_000,
      }),
    );

    // The tile still shows what the fee would cost, but cannot be selected.
    expect(quote.options[0]).toMatchObject({
      choice: { kind: 'lbtc' },
      feeAmount: FALLBACK_FEE,
      isEnabled: false,
    });
    expect(taxiOf(quote)).toMatchObject({ feeAssetId: AssetId.USDT_LIQUID, isEnabled: true });
    expect(quote.defaultChoice).toEqual({ kind: 'taxi' });
    expect(quote.error).toBeNull();
    expect(quote.vsize).toBeNull();
    expect(quote.sweepTotal).toBeNull();
  });

  it('disables L-BTC on a zero-vsize estimate even when the balance looks sufficient', () => {
    // A zero vsize is what "no real estimate" looks like on the device: GDK answered,
    // but could not build the transaction, so 10k sats > 44 still cannot pay.
    const quote = resolveSendFeeQuote(
      inputs({ gdkEstimate: gdk(77, 0), networkFeeAssetBalance: 10_000 }),
    );

    expect(quote.options[0].isEnabled).toBe(false);
    expect(quote.defaultChoice).toBeNull();
    expect(quote.error).toEqual({
      kind: 'insufficientFee',
      feeAssetId: AssetId.LBTC,
      balance: 10_000,
      required: FALLBACK_FEE,
    });
  });

  it('enables L-BTC exactly at the fee: one sat short is disabled', () => {
    const at = (networkFeeAssetBalance: number) =>
      resolveSendFeeQuote(inputs({ gdkEstimate: gdk(34, 200), networkFeeAssetBalance }));

    const short = at(33);
    expect(short.options[0].isEnabled).toBe(false);
    expect(short.defaultChoice).toBeNull();
    expect(short.error).toEqual({
      kind: 'insufficientFee',
      feeAssetId: AssetId.LBTC,
      balance: 33,
      required: 34,
    });

    const exact = at(34);
    expect(exact.options[0].isEnabled).toBe(true);
    expect(exact.defaultChoice).toEqual({ kind: 'lbtc' });
    expect(exact.error).toBeNull();
  });

  it('reports no payable option when neither asset covers the fee, naming the L-BTC shortfall', () => {
    const quote = resolveSendFeeQuote(inputs({ asset: usdt, taxiFee: TAXI_FEE, assetBalance: 0 }));

    expect(quote.options).toHaveLength(2);
    expect(quote.options.some(option => option.isEnabled)).toBe(false);
    expect(quote.defaultChoice).toBeNull();
    // Sourcing the shortfall from the Taxi option would quote L-USDt for a 44-sat L-BTC gap.
    expect(quote.error).toEqual({
      kind: 'insufficientFee',
      feeAssetId: AssetId.LBTC,
      balance: 0,
      required: FALLBACK_FEE,
    });
  });

  it('GDK error with Taxi enabled -> no error, Taxi default', () => {
    const quote = resolveSendFeeQuote(
      inputs({
        asset: usdt,
        amount: 1_000_000,
        gdkError: new Error('GDK session lost'),
        taxiFee: TAXI_FEE,
        assetBalance: 10_000_000,
      }),
    );

    expect(quote.defaultChoice).toEqual({ kind: 'taxi' });
    expect(quote.error).toBeNull();
  });

  it('GDK error with nothing payable -> estimateFailed carrying the GDK cause, tiles still present', () => {
    const cause = new Error('GDK session lost');
    const quote = resolveSendFeeQuote(inputs({ gdkError: cause, networkFeeAssetBalance: 10_000 }));

    expect(quote.options).toHaveLength(1);
    expect(quote.error).toEqual({ kind: 'estimateFailed', cause });
  });

  it.each(['id_insufficient_funds', 'Insufficient funds for fees'])(
    'GDK refusing the dry run with "%s" is the L-BTC shortfall, not a failed estimate',
    code => {
      const quote = resolveSendFeeQuote(
        inputs({ asset: usdt, gdkError: new GdkError(code), networkFeeAssetBalance: 20 }),
      );

      expect(quote.error).toEqual({
        kind: 'insufficientFee',
        feeAssetId: AssetId.LBTC,
        balance: 20,
        required: FALLBACK_FEE,
      });
    },
  );

  it('sweepTotal includes the fee for an L-BTC sweep and excludes it for an L-USDt sweep', () => {
    const lbtcSweep = resolveSendFeeQuote(
      inputs({ sendAll: true, gdkEstimate: gdk(77, 141, 73_690), networkFeeAssetBalance: 100_000 }),
    );
    expect(lbtcSweep.sweepTotal).toBe(73_767);

    const usdtSweep = resolveSendFeeQuote(
      inputs({
        asset: usdt,
        sendAll: true,
        gdkEstimate: gdk(77, 141, 5_000_000),
        networkFeeAssetBalance: 100_000,
      }),
    );
    expect(usdtSweep.sweepTotal).toBe(5_000_000);

    const notSweeping = resolveSendFeeQuote(
      inputs({ gdkEstimate: gdk(77, 141, 73_690), networkFeeAssetBalance: 100_000 }),
    );
    expect(notSweeping.sweepTotal).toBeNull();
  });
});

describe('resolveSendFeeQuote: Taxi affordability', () => {
  const TAXI_FEE = 4_150_000;

  const taxi = (overrides: Partial<SendFeeQuoteInputs>) =>
    taxiOf(resolveSendFeeQuote(inputs({ asset: usdt, taxiFee: TAXI_FEE, ...overrides })));

  it('sweep: enabled iff the balance is strictly more than the fee (#833)', () => {
    // Equality would leave the recipient a 0-value output.
    expect(taxi({ sendAll: true, amount: TAXI_FEE, assetBalance: TAXI_FEE })).toMatchObject({
      isEnabled: false,
    });
    expect(taxi({ sendAll: true, amount: TAXI_FEE + 1, assetBalance: TAXI_FEE + 1 })).toMatchObject(
      {
        isEnabled: true,
        feeAmount: TAXI_FEE,
      },
    );
  });

  it('normal send: enabled iff the balance covers amount + fee, boundary exact', () => {
    const SEND = 1_000_000;

    // The whole balance is exactly one fee: enough to pay it, nothing left to send.
    expect(taxi({ amount: SEND, assetBalance: TAXI_FEE })).toMatchObject({ isEnabled: false });
    expect(taxi({ amount: SEND, assetBalance: TAXI_FEE + SEND - 1 })).toMatchObject({
      isEnabled: false,
    });
    expect(taxi({ amount: SEND, assetBalance: TAXI_FEE + SEND })).toMatchObject({
      isEnabled: true,
      feeAmount: TAXI_FEE,
    });
  });
});

describe('defaultChoice', () => {
  const TAXI_FEE = 4_400_000;

  const liquidUsdt = (overrides: Partial<SendFeeQuoteInputs> = {}) =>
    resolveSendFeeQuote(
      inputs({
        asset: usdt,
        amount: 1_000_000,
        taxiFee: TAXI_FEE,
        assetBalance: 10_000_000,
        ...overrides,
      }),
    );

  it('prefers L-BTC when it can pay, since Taxi adds a service fee', () => {
    const quote = liquidUsdt({ gdkEstimate: gdk(34, 200), networkFeeAssetBalance: 1_000 });

    expect(quote.options.every(option => option.isEnabled)).toBe(true);
    expect(quote.defaultChoice).toEqual({ kind: 'lbtc' });
  });

  it('falls back to Taxi only when L-BTC cannot pay (#500)', () => {
    expect(liquidUsdt().defaultChoice).toEqual({ kind: 'taxi' });
  });

  it('yields no default when L-BTC cannot pay and Taxi is unavailable or unaffordable', () => {
    const noTaxi = liquidUsdt({ taxiFee: null });
    expect(noTaxi.options).toHaveLength(1);
    expect(noTaxi.defaultChoice).toBeNull();

    const unaffordable = liquidUsdt({ assetBalance: 0 });
    expect(unaffordable.options).toHaveLength(2);
    expect(unaffordable.options.some(option => option.isEnabled)).toBe(false);
    expect(unaffordable.defaultChoice).toBeNull();
  });
});

describe('withTaxiOption', () => {
  const TAXI_FEE = 4_400_000;

  const synced: Pick<
    SendFeeQuoteInputs,
    'asset' | 'sendAll' | 'amount' | 'taxiFee' | 'assetBalance'
  > = {
    asset: usdt,
    sendAll: false,
    amount: 1_000_000,
    taxiFee: TAXI_FEE,
    assetBalance: 10_000_000,
  };

  it('clears insufficientFee and defaults to Taxi when L-BTC is disabled', () => {
    const quote = resolveSendFeeQuote(inputs({ asset: usdt, amount: 1_000_000 }));
    expect(quote.error).toMatchObject({ kind: 'insufficientFee' });

    const withTaxi = withTaxiOption(quote, synced);

    expect(withTaxi.options).toHaveLength(2);
    expect(withTaxi.defaultChoice).toEqual({ kind: 'taxi' });
    expect(withTaxi.error).toBeNull();
  });

  it('keeps the lbtc default when L-BTC is enabled', () => {
    const quote = resolveSendFeeQuote(
      inputs({
        asset: usdt,
        amount: 1_000_000,
        gdkEstimate: gdk(34, 200),
        networkFeeAssetBalance: 1_000,
      }),
    );

    expect(withTaxiOption(quote, synced).defaultChoice).toEqual({ kind: 'lbtc' });
  });

  it('is the identity when taxiFee is null', () => {
    const quote = resolveSendFeeQuote(inputs({ asset: usdt, amount: 1_000_000 }));

    expect(withTaxiOption(quote, { ...synced, taxiFee: null })).toBe(quote);
  });

  it('carries sendAll through: a sweep needs strictly more than the fee', () => {
    const sweptAt = (assetBalance: number) =>
      taxiOf(
        withTaxiOption(resolveSendFeeQuote(inputs({ asset: usdt, sendAll: true })), {
          ...synced,
          sendAll: true,
          amount: assetBalance,
          assetBalance,
        }),
      );

    expect(sweptAt(TAXI_FEE)).toMatchObject({ isEnabled: false });
    expect(sweptAt(TAXI_FEE + 1)).toMatchObject({ isEnabled: true });
  });

  it('replaces an existing taxi option instead of appending', () => {
    const quote = resolveSendFeeQuote(
      inputs({ asset: usdt, amount: 1_000_000, taxiFee: TAXI_FEE, assetBalance: 10_000_000 }),
    );
    expect(quote.options).toHaveLength(2);

    const withTaxi = withTaxiOption(quote, { ...synced, taxiFee: 4_150_000 });

    expect(withTaxi.options).toHaveLength(2);
    expect(taxiOf(withTaxi)).toMatchObject({ feeAmount: 4_150_000 });
  });
});

describe('sendFeeCard', () => {
  const syncing: TaxiWait = { kind: 'syncing', feeAssetId: AssetId.USDT_LIQUID };
  const syncFailed: TaxiWait = { kind: 'syncFailed', feeAssetId: AssetId.USDT_LIQUID };
  const cause = new Error('GDK session lost');

  const noLbtc = resolveSendFeeQuote(inputs({ asset: usdt }));
  const lbtcPays = resolveSendFeeQuote(
    inputs({ asset: usdt, gdkEstimate: gdk(34, 200), networkFeeAssetBalance: 1_000 }),
  );
  const gdkFailed = resolveSendFeeQuote(inputs({ asset: usdt, gdkError: cause }));
  const noBtc = bitcoin({ networkFeeAssetBalance: 100 });

  const shortfall: SendFeeCard = { kind: 'insufficientFee' };
  const scanFailed: SendFeeCard = { kind: 'taxiSyncFailed' };
  const failedEstimate: SendFeeCard = { kind: 'estimateFailed', cause };

  it.each<[string, SendFeeQuote, TaxiWait | null, SendFeeCard | null]>([
    ['an L-BTC shortfall with no Taxi to wait for', noLbtc, null, shortfall],
    ['no card for an L-BTC shortfall while LWK scans', noLbtc, syncing, null],
    ['the failed scan instead of an L-BTC shortfall', noLbtc, syncFailed, scanFailed],
    ['the failed scan even when L-BTC pays', lbtcPays, syncFailed, scanFailed],
    ['a failed estimate ahead of a Taxi wait', gdkFailed, syncing, failedEstimate],
    ['no card for a BTC shortfall, which gets the sheet', noBtc, null, null],
  ])('shows %s', (_case, quote, taxiWait, card) => {
    const selectedFee = quote.defaultChoice ? applyFeeChoice(quote, quote.defaultChoice) : null;

    expect(sendFeeCard({ error: quote.error, selectedFee, taxiWait })).toEqual(card);
  });
});

describe('applyFeeChoice', () => {
  it('custom = ceil(rate x vsize), enabled iff amount + fee fits the balance', () => {
    expect(
      applyFeeChoice(bitcoin({ networkFeeAssetBalance: 1_423 }), { kind: 'custom', feeRate: 3 }),
    ).toMatchObject({
      feeAssetId: AssetId.BTC,
      feeAmount: 423,
      isEnabled: true,
      build: 'gdk',
      feeRate: 3,
    });
    expect(
      applyFeeChoice(bitcoin({ networkFeeAssetBalance: 1_422 }), { kind: 'custom', feeRate: 3 })
        ?.isEnabled,
    ).toBe(false);
  });

  it('custom gets the time of the fastest tier it keeps up with, none below Economy', () => {
    const quote = bitcoin({ rates: { ...RATES, [TransactionPriority.ECONOMY]: 5 } });
    const speed = (feeRate: number) => applyFeeChoice(quote, { kind: 'custom', feeRate })?.speed;

    expect(speed(20)).toBe(TransactionPriority.PRIORITY);
    expect(speed(12)).toBe(TransactionPriority.STANDARD);
    expect(speed(5)).toBe(TransactionPriority.ECONOMY);
    expect(speed(4)).toBeNull();
  });

  it('custom -> null without a vsize, and on a quote that offers no custom rate', () => {
    expect(
      applyFeeChoice(bitcoin({ gdkEstimate: null }), { kind: 'custom', feeRate: 3 }),
    ).toBeNull();

    // Liquid has a vsize but no custom tile, so pricing one would invent an L-BTC fee.
    const liquid = resolveSendFeeQuote(
      inputs({ gdkEstimate: gdk(34, 200), networkFeeAssetBalance: 1_000 }),
    );
    expect(liquid.vsize).toBe(200);
    expect(liquid.minCustomFeeRate).toBeNull();
    expect(applyFeeChoice(liquid, { kind: 'custom', feeRate: 3 })).toBeNull();
  });

  it('tier absent from the quote -> null', () => {
    const quote = bitcoin({ networkFeeAssetBalance: 3_000 }); // only Standard is affordable

    expect(applyFeeChoice(quote, PRIORITY)).toBeNull();
    expect(applyFeeChoice(quote, STANDARD)).toBe(quote.options[0]);
  });

  it('taxi -> build taxi with feeRate null and feeAssetId = the sent asset', () => {
    const quote = resolveSendFeeQuote(
      inputs({ asset: usdt, amount: 1_000_000, taxiFee: 4_400_000, assetBalance: 10_000_000 }),
    );
    const selected = applyFeeChoice(quote, { kind: 'taxi' });

    expect(selected).toBe(quote.options[1]);
    expect(selected).toMatchObject({
      build: 'taxi',
      feeRate: null,
      feeAssetId: AssetId.USDT_LIQUID,
      feeAmount: 4_400_000,
    });
  });
});

describe('reconcileChoice', () => {
  it('null -> defaultChoice', () => {
    expect(reconcileChoice(bitcoin(), null)).toEqual(STANDARD);
  });

  it('keeps an enabled pick', () => {
    expect(reconcileChoice(bitcoin(), PRIORITY)).toEqual(PRIORITY);
  });

  it('a disabled or absent pick falls back to defaultChoice', () => {
    // Priority is priced above the balance, so it is not in the quote at all.
    expect(reconcileChoice(bitcoin({ networkFeeAssetBalance: 3_000 }), PRIORITY)).toEqual(STANDARD);

    // The L-BTC tile is present but unusable; Taxi is the only payable option.
    const liquid = resolveSendFeeQuote(
      inputs({ asset: usdt, amount: 1_000_000, taxiFee: 4_400_000, assetBalance: 10_000_000 }),
    );
    expect(reconcileChoice(liquid, { kind: 'lbtc' })).toEqual({ kind: 'taxi' });
  });

  it('custom survives with a vsize even when unaffordable, falls back without one', () => {
    const custom = { kind: 'custom', feeRate: 50 } as const; // 50 x 141 = 7050

    expect(reconcileChoice(bitcoin({ networkFeeAssetBalance: 3_000 }), custom)).toEqual(custom);
    expect(reconcileChoice(bitcoin({ gdkEstimate: null }), custom)).toBeNull();
  });
});

describe('deriveRecipientAmount', () => {
  const SWEEP_AMOUNT = 73_690;
  const SWEEP_TOTAL = 73_767;

  const btcSweep = bitcoin({
    sendAll: true,
    amount: SWEEP_AMOUNT,
    gdkEstimate: gdk(77, 141, SWEEP_AMOUNT),
  });

  const recipient = (
    overrides: { sweep?: boolean; selected?: SendFeeOption | null; spendableBalance?: number } = {},
  ) =>
    deriveRecipientAmount({
      assetId: AssetId.BTC,
      amount: SWEEP_AMOUNT,
      sweep: true,
      quote: btcSweep,
      selected: btcSweep.options[0],
      spendableBalance: 0,
      ...overrides,
    });

  it('non-sweep passes amount through whatever is selected', () => {
    expect(recipient({ sweep: false })).toBe(SWEEP_AMOUNT);
  });

  it('sweep with no selection yet -> amount', () => {
    expect(recipient({ selected: null })).toBe(SWEEP_AMOUNT);
  });

  it('BTC/L-BTC: recipientAmount + feeAmount === sweepTotal for every option (73690 + 77 = 73767)', () => {
    const priced: SendFeeOption[] = [...btcSweep.options];
    const custom = applyFeeChoice(btcSweep, { kind: 'custom', feeRate: 3 });
    if (custom) priced.push(custom);

    expect(priced).toHaveLength(3);
    for (const selected of priced) {
      expect(recipient({ selected }) + selected.feeAmount).toBe(SWEEP_TOTAL);
    }
  });

  it('never goes negative when the fee exceeds the swept total, on either branch', () => {
    const dust = bitcoin({ sendAll: true, amount: 100, gdkEstimate: gdk(77, 141, 100) });

    expect(
      deriveRecipientAmount({
        assetId: AssetId.BTC,
        amount: 100,
        sweep: true,
        quote: dust,
        selected: dust.options[0],
        spendableBalance: 0,
      }),
    ).toBe(0);

    const taxiDust = resolveSendFeeQuote(
      inputs({
        asset: usdt,
        sendAll: true,
        amount: 1_000_000,
        taxiFee: 4_400_000,
        assetBalance: 10_000_000,
      }),
    );

    expect(
      deriveRecipientAmount({
        assetId: AssetId.USDT_LIQUID,
        amount: 1_000_000,
        sweep: true,
        quote: taxiDust,
        selected: taxiOf(taxiDust) ?? null,
        spendableBalance: 0,
      }),
    ).toBe(0);
  });

  it('prefers GDK sweepTotal over a stale wallet balance', () => {
    // After a sweep the wallet keeps reporting the spent balance for the rest of the session.
    expect(recipient({ spendableBalance: 5_000_000 })).toBe(SWEEP_TOTAL - 1_692);
  });

  it('uses spendableBalance when GDK gave no sweepTotal', () => {
    const noSweepTotal = bitcoin();
    expect(noSweepTotal.sweepTotal).toBeNull();
    expect(noSweepTotal.options[0].feeAmount).toBe(1_692);

    expect(
      deriveRecipientAmount({
        assetId: AssetId.BTC,
        amount: SWEEP_AMOUNT,
        sweep: true,
        quote: noSweepTotal,
        selected: noSweepTotal.options[0],
        spendableBalance: 80_000,
      }),
    ).toBe(80_000 - 1_692);
  });

  it('Taxi deducts the L-USDt fee from amount', () => {
    const quote = resolveSendFeeQuote(
      inputs({
        asset: usdt,
        sendAll: true,
        amount: 10_000_000,
        taxiFee: 4_400_000,
        assetBalance: 10_000_000,
      }),
    );

    expect(
      deriveRecipientAmount({
        assetId: AssetId.USDT_LIQUID,
        amount: 10_000_000,
        sweep: true,
        quote,
        selected: taxiOf(quote) ?? null,
        spendableBalance: 0,
      }),
    ).toBe(5_600_000);
  });

  it('L-USDt paying L-BTC returns sweepTotal ?? amount', () => {
    const swept = resolveSendFeeQuote(
      inputs({
        asset: usdt,
        sendAll: true,
        amount: 10_000_000,
        gdkEstimate: gdk(77, 141, 9_900_000),
        networkFeeAssetBalance: 100_000,
      }),
    );
    expect(
      deriveRecipientAmount({
        assetId: AssetId.USDT_LIQUID,
        amount: 10_000_000,
        sweep: true,
        quote: swept,
        selected: swept.options[0],
        spendableBalance: 0,
      }),
    ).toBe(9_900_000);

    const noEstimate = resolveSendFeeQuote(
      inputs({ asset: usdt, sendAll: true, amount: 10_000_000, networkFeeAssetBalance: 100_000 }),
    );
    expect(
      deriveRecipientAmount({
        assetId: AssetId.USDT_LIQUID,
        amount: 10_000_000,
        sweep: true,
        quote: noEstimate,
        selected: noEstimate.options[0],
        spendableBalance: 0,
      }),
    ).toBe(10_000_000);
  });
});
