import { waitFor } from '@testing-library/react-native';
import * as lwk from 'aqua-neo-lwk';
import * as liquid from 'liquidjs-lib';
import { transactionMetadataStorage } from '../../src/services/transactions/TransactionMetadataStorage';
import { walletService } from '../../src/services/wallet/WalletService';
import { lwkService } from '../../src/services/lwk/LwkService';
import type { UnblindedUtxo } from '../../src/services/lwk/LwkTypes';
import { AssetId, AssetLiquidId } from '../../src/services/wallet/types';
import type { ErrorLocalizationContext } from '../../src/services/errors/LocalizableError';
import {
  sideswapPayjoinService,
  taxiNetworkFee,
  taxiTxShape,
} from '../../src/services/swap/sideswap/payjoin/SideswapPayjoinService';
import {
  TAXI_MAX_FEE_HEADROOM_USDT,
  TaxiBalanceOutOfSyncError,
  TaxiVerificationError,
  isTaxiFeeApproved,
  maxApprovedTaxiFee,
} from '../../src/services/swap/sideswap/payjoin/taxiVerification';
import { logger } from '../../src/utils/logger';
import { FakeNetwork } from '../kit/fakes/fakeNetwork';
import { expectNoSecretsLogged, withRealDatabase } from '../kit/helpers';
import {
  openWallet,
  TAXI_BLINDERS,
  TAXI_BLINDING_DATA,
  TAXI_SECRETS,
  WALLET_ID,
} from '../kit/lwkWallet';

const { __mocks: mocks } = lwk as unknown as {
  __mocks: {
    wollet: { buildTaxiTxAsync: jest.Mock; utxosFlatAsync: jest.Mock };
    electrum: { broadcastAsync: jest.Mock; fullScanAsync: jest.Mock };
  };
};

const USDT = 100_000_000;
const APPROVED_FEE = 7_000_000;
const BALANCE = 1_000 * USDT;

interface OutpointRef {
  txid: string;
  vout: number;
}

const WALLET_USDT = { txid: 'a1'.repeat(31) + '01', vout: 0 };
const WALLET_LBTC = { txid: 'b2'.repeat(31) + '02', vout: 1 };
const WALLET_DEPIX = { txid: 'c3'.repeat(31) + '03', vout: 0 };
const SERVER_LBTC = { txid: 'd4'.repeat(31) + '04', vout: 2 };

const walletUtxo = (outpoint: OutpointRef, assetId: string, value: number): UnblindedUtxo => ({
  txid: outpoint.txid,
  vout: outpoint.vout,
  assetId,
  value: BigInt(value),
  assetBf: '00',
  valueBf: '00',
  address: 'lq1qqwallet',
  scriptPubkey: '0014',
  height: 100,
});

const WALLET_UTXOS: UnblindedUtxo[] = [
  walletUtxo(WALLET_USDT, AssetLiquidId.USDt, BALANCE),
  walletUtxo(WALLET_LBTC, AssetLiquidId.LBTC, 1_000),
  walletUtxo(WALLET_DEPIX, AssetLiquidId.DePix, 500),
];

/** The shape `utxosFlatAsync` returns from Rust. */
const toNative = (utxo: UnblindedUtxo) => ({
  txid: utxo.txid,
  vout: utxo.vout,
  asset: utxo.assetId,
  value: utxo.value,
  assetBf: utxo.assetBf,
  valueBf: utxo.valueBf,
  address: utxo.address,
  scriptPubkey: utxo.scriptPubkey,
  height: utxo.height,
});

function taxiTxHex(): string {
  const tx = new liquid.Transaction();
  for (const { txid, vout } of [WALLET_USDT, SERVER_LBTC]) {
    tx.addInput(Buffer.from(txid, 'hex').reverse(), vout);
  }
  return tx.toHex();
}

async function startWallet(): Promise<void> {
  await openWallet({ synced: true, viaMnemonic: false });
  walletService.initialize(
    new FakeNetwork({
      [AssetLiquidId.LBTC]: 1_000,
      [AssetLiquidId.USDt]: BALANCE,
    }).asNetworkService(),
    new FakeNetwork({ [AssetLiquidId.BTC]: 0 }).asNetworkService(),
    WALLET_ID,
  );
  await walletService.refresh();
}

function nativeBuild(assetFee: number): void {
  mocks.wollet.buildTaxiTxAsync.mockResolvedValueOnce({
    tag: 'Signed',
    inner: {
      txHex: taxiTxHex(),
      networkFee: 49n,
      assetFee: BigInt(assetFee),
      unblindedOutputs: TAXI_SECRETS,
    },
  });
}

const walletSees = (utxos: UnblindedUtxo[]): void => {
  mocks.wollet.utxosFlatAsync.mockResolvedValueOnce(utxos.map(toNative));
};

const broadcastSucceeds = (): void => {
  mocks.electrum.broadcastAsync.mockResolvedValueOnce('f'.repeat(64));
};

const scans = (): number => mocks.electrum.fullScanAsync.mock.calls.length;

const sendTaxi = (amount = 10 * USDT, sendAll = false) =>
  walletService.sendTaxiTransaction({
    address: 'lq1qqrecipient',
    amount,
    assetId: AssetId.USDT_LIQUID,
    sendAll,
    approvedFee: APPROVED_FEE,
  });

const ctx = {
  t: (key: string, options?: Record<string, unknown>) =>
    options ? `t:${key}:${JSON.stringify(options)}` : `t:${key}`,
  formatCrypto: (amount: number) => `c:${amount}`,
} as unknown as ErrorLocalizationContext;

describe('the fee a Taxi build may charge', () => {
  it.each([
    { approved: 7_000_000, ceiling: 14_000_000 },
    { approved: 40_000_000, ceiling: 80_000_000 },
    { approved: 120_000_000, ceiling: 120_000_000 + TAXI_MAX_FEE_HEADROOM_USDT },
    { approved: 400_000_000, ceiling: 400_000_000 + TAXI_MAX_FEE_HEADROOM_USDT },
  ])('is twice the approved $approved, at most 1 USDt above it', ({ approved, ceiling }) => {
    expect(maxApprovedTaxiFee(approved)).toBe(ceiling);
  });

  it.each([
    { fee: 14_000_000, approved: APPROVED_FEE, ok: true },
    { fee: 14_000_001, approved: APPROVED_FEE, ok: false },
    { fee: 122_000_000, approved: 120_000_000, ok: true },
    { fee: 220_000_001, approved: 120_000_000, ok: false },
    { fee: 0, approved: APPROVED_FEE, ok: true },
    { fee: 7_000_000.5, approved: APPROVED_FEE, ok: false },
    { fee: NaN, approved: APPROVED_FEE, ok: false },
    { fee: 7_000_000, approved: 0, ok: false },
    { fee: 7_000_000, approved: NaN, ok: false },
  ])('approves a fee of $fee against $approved: $ok', ({ fee, approved, ok }) => {
    expect(isTaxiFeeApproved(fee, approved)).toBe(ok);
  });
});

describe('the network fee the Review estimate assumes', () => {
  it.each([
    { walletInputs: 1, walletOutputs: 2, sats: 49 },
    { walletInputs: 1, walletOutputs: 1, sats: 42 },
    { walletInputs: 2, walletOutputs: 2, sats: 58 },
    { walletInputs: 2, walletOutputs: 1, sats: 51 },
    { walletInputs: 23, walletOutputs: 2, sats: 251 },
  ])(
    'prices $walletInputs nested wallet inputs and $walletOutputs outputs at $sats sats, as the crate does',
    ({ walletInputs, walletOutputs, sats }) => {
      expect(taxiNetworkFee({ walletInputs, walletOutputs })).toBe(sats);
    },
  );

  const ids = { usdtId: AssetLiquidId.USDt };
  const usdt = (value: number, index: number): UnblindedUtxo =>
    walletUtxo({ txid: WALLET_USDT.txid, vout: index }, AssetLiquidId.USDt, value);
  const manyUsdt = Array.from({ length: 23 }, (_, index) => usdt(10 * USDT, index));

  it('counts the largest USDt inputs that cover the amount, the recipient and USDt change', () => {
    const shape = taxiTxShape([usdt(1 * USDT, 0), usdt(5 * USDT, 1), usdt(3 * USDT, 2)], {
      ...ids,
      amount: 7 * USDT,
      sendAll: false,
    });

    expect(shape).toEqual({ walletInputs: 2, walletOutputs: 2 });
  });

  it('counts every USDt coin and the recipient alone on a send-all', () => {
    const shape = taxiTxShape([...manyUsdt, ...WALLET_UTXOS], {
      ...ids,
      amount: BALANCE,
      sendAll: true,
    });

    expect(shape).toEqual({ walletInputs: 24, walletOutputs: 1 });
  });
});

describe('TaxiVerificationError', () => {
  it('localizes to the send key and keeps the technical reason as the detail', () => {
    const error = new TaxiVerificationError('spends 1 wallet output');

    expect(error.name).toBe('TaxiVerificationError');
    expect(error.toLocalizedMessage(ctx)).toBe('t:sendTaxiVerificationFailed');
    expect(error.toLocalizedDetail(ctx)).toBe('spends 1 wallet output');
  });

  it('details a broken fee bound with formatted amounts', () => {
    const error = new TaxiVerificationError('fee 20 above 14', {
      assetFee: 20,
      approvedFee: 7,
      ceiling: 14,
    });

    expect(error.toLocalizedDetail(ctx)).toBe(
      't:sendTaxiVerificationFeeDetail:{"fee":"c:20","ceiling":"c:14"}',
    );
  });
});

describe('the Taxi option on Review', () => {
  beforeEach(() => lwkService.reset());
  afterEach(() => lwkService.reset());

  it.each([
    { source: 'the GDK descriptor', viaMnemonic: false, offered: true },
    { source: 'the mnemonic', viaMnemonic: true, offered: false },
  ])(
    'is offered on a synced wallet opened from $source: $offered',
    async ({ viaMnemonic, offered }) => {
      await openWallet({ synced: true, viaMnemonic });

      expect(sideswapPayjoinService.isAvailable()).toBe(offered);
    },
  );
});

describe('sendTaxiTransaction against a SideSwap-priced build', () => {
  beforeEach(async () => {
    await lwkService.reset();
    await startWallet();
  });

  afterEach(async () => {
    walletService.destroy();
    await lwkService.reset();
  });

  it('broadcasts a build whose fee is within twice the fee Review showed', async () => {
    nativeBuild(7_800_000);
    broadcastSucceeds();

    const result = await sendTaxi();

    expect(mocks.electrum.broadcastAsync).toHaveBeenCalledTimes(1);
    expect(mocks.wollet.buildTaxiTxAsync).toHaveBeenCalledWith(
      expect.anything(),
      BigInt(10 * USDT),
      'lq1qqrecipient',
      AssetLiquidId.USDt,
      false,
    );
    expect(result.assetFee).toBe(7_800_000);
    expect(result.sentAmount).toBe(10 * USDT);
  });

  it('refuses a build whose fee is one unit above the ceiling and broadcasts nothing', async () => {
    nativeBuild(14_000_001);

    await expect(sendTaxi()).rejects.toBeInstanceOf(TaxiVerificationError);
    expect(mocks.electrum.broadcastAsync).not.toHaveBeenCalled();
  });

  it('refuses a build that would spend other wallet funds and broadcasts nothing', async () => {
    mocks.wollet.buildTaxiTxAsync.mockResolvedValueOnce({
      tag: 'UnapprovedSpend',
      inner: { asset: AssetLiquidId.LBTC, amount: 5_000n },
    });

    await expect(sendTaxi()).rejects.toMatchObject({
      name: 'TaxiVerificationError',
      message: expect.stringContaining(`5000 of ${AssetLiquidId.LBTC}`),
    });
    expect(mocks.electrum.broadcastAsync).not.toHaveBeenCalled();
  });

  it('syncs LWK once when it holds less L-USDt than Review showed, then sends the Review amount', async () => {
    const before = [
      walletUtxo(WALLET_USDT, AssetLiquidId.USDt, 600 * USDT),
      walletUtxo(WALLET_LBTC, AssetLiquidId.LBTC, 1_000),
      walletUtxo(WALLET_DEPIX, AssetLiquidId.DePix, 500),
    ];
    const arrived = walletUtxo({ txid: WALLET_USDT.txid, vout: 1 }, AssetLiquidId.USDt, 400 * USDT);
    walletSees(before);
    walletSees([...before, arrived]);
    nativeBuild(7_800_000);
    broadcastSucceeds();
    const scansBefore = scans();

    const result = await sendTaxi(BALANCE, true);

    expect(scans() - scansBefore).toBe(1);
    expect(mocks.wollet.buildTaxiTxAsync).toHaveBeenCalledWith(
      expect.anything(),
      BigInt(BALANCE),
      'lq1qqrecipient',
      AssetLiquidId.USDt,
      true,
    );
    expect(result.sentAmount).toBe(BALANCE - 7_800_000);
  });

  it('sends no more than Review showed when LWK holds more L-USDt', async () => {
    const laterCoin = walletUtxo({ txid: WALLET_USDT.txid, vout: 1 }, AssetLiquidId.USDt, 5 * USDT);
    walletSees([...WALLET_UTXOS, laterCoin]);
    nativeBuild(7_800_000);
    broadcastSucceeds();

    const result = await sendTaxi(BALANCE, true);

    expect(mocks.wollet.buildTaxiTxAsync).toHaveBeenCalledWith(
      expect.anything(),
      BigInt(BALANCE),
      'lq1qqrecipient',
      AssetLiquidId.USDt,
      true,
    );
    expect(result.sentAmount).toBe(BALANCE - 7_800_000);
  });

  it('refuses a send-all LWK still cannot cover after the sync, and builds nothing', async () => {
    const short = [
      walletUtxo(WALLET_USDT, AssetLiquidId.USDt, 600 * USDT),
      walletUtxo({ txid: WALLET_USDT.txid, vout: 1 }, AssetLiquidId.USDt, 395 * USDT),
      walletUtxo(WALLET_LBTC, AssetLiquidId.LBTC, 1_000),
    ];
    walletSees(short);
    walletSees(short);
    const scansBefore = scans();

    const error = await sendTaxi(BALANCE, true).catch((cause: unknown) => cause);

    expect(error).toMatchObject({ name: 'TaxiBalanceOutOfSyncError' });
    expect((error as TaxiBalanceOutOfSyncError).toLocalizedMessage(ctx)).toBe(
      't:sendTaxiBalanceOutOfSync',
    );
    expect(scans() - scansBefore).toBe(1);
    expect(mocks.wollet.buildTaxiTxAsync).not.toHaveBeenCalled();
    expect(mocks.electrum.broadcastAsync).not.toHaveBeenCalled();
  });

  it('refuses a send-all when LWK holds no L-USDt coin, before the crate sees a zero amount', async () => {
    const noUsdt = [walletUtxo(WALLET_LBTC, AssetLiquidId.LBTC, 1_000)];
    walletSees(noUsdt);
    walletSees(noUsdt);

    await expect(sendTaxi(BALANCE, true)).rejects.toMatchObject({
      name: 'TaxiBalanceOutOfSyncError',
    });
    expect(mocks.wollet.buildTaxiTxAsync).not.toHaveBeenCalled();
    expect(mocks.electrum.broadcastAsync).not.toHaveBeenCalled();
  });

  it('builds and broadcasts nothing while LWK is logged in to another wallet', async () => {
    await lwkService.logout();
    await openWallet({ synced: true, viaMnemonic: false, walletId: 'wallet2' });

    await expect(sendTaxi()).rejects.toThrow('taxi: LWK is logged in to another wallet');
    expect(mocks.wollet.buildTaxiTxAsync).not.toHaveBeenCalled();
    expect(mocks.electrum.broadcastAsync).not.toHaveBeenCalled();
  });

  it('reports the send as sent when its record cannot be saved, and logs no blinding data', async () => {
    logger.clearHistory();
    nativeBuild(7_800_000);
    broadcastSucceeds();

    await expect(sendTaxi()).resolves.toMatchObject({ txId: 'f'.repeat(64) });

    await waitFor(() => expect(logger.getHistory()).toContain('Failed to save tx metadata'));
    expectNoSecretsLogged(TAXI_BLINDERS);
  });

  // Last in the file: withRealDatabase() opens the database for every test after it.
  describe('with the database open', () => {
    withRealDatabase();

    it('stores the blinding data of the outputs the wallet cannot unblind, out of the log', async () => {
      logger.clearHistory();
      nativeBuild(7_800_000);
      broadcastSucceeds();

      const { txId } = await sendTaxi();

      await waitFor(async () =>
        expect(await transactionMetadataStorage.getByTxHash(txId, WALLET_ID)).toMatchObject({
          blindingData: TAXI_BLINDING_DATA,
        }),
      );
      expectNoSecretsLogged(TAXI_BLINDERS);
    });
  });
});
