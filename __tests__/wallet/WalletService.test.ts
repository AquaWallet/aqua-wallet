// The LWK TurboModule is not registered under jest; importing it throws.
jest.mock('aqua-neo-lwk', () => ({}));

import type { BroadcastEvent } from '../../src/services/network/NetworkService';
import { walletService } from '../../src/services/wallet/WalletService';
import {
  AssetId,
  AssetLiquidId,
  EMPTY_BALANCE,
  WalletEvent,
} from '../../src/services/wallet/types';
import { FakeNetwork } from '../kit/fakes/fakeNetwork';
import { databaseService } from '../../src/services/database';

const BTC_BALANCE = 50_000;
const FUNDED = { [AssetLiquidId.LBTC]: 1000, [AssetLiquidId.USDt]: 1_695_288_518 };

async function startWallet(liquidBalance: Record<string, number>) {
  const liquid = new FakeNetwork(liquidBalance);
  const bitcoin = new FakeNetwork({ [AssetLiquidId.BTC]: BTC_BALANCE });
  walletService.initialize(liquid.asNetworkService(), bitcoin.asNetworkService(), 'test-wallet');
  await walletService.refresh();
  return { liquid, bitcoin };
}

function broadcastUsdtSend(
  network: FakeNetwork,
  spend: { amount: number; fee: number; usdtInput: number; lbtcInput: number },
): void {
  const event: BroadcastEvent = {
    txHash: 'spend',
    spend: {
      kind: 'send',
      assetId: AssetId.USDT_LIQUID,
      amount: spend.amount,
      feeAmount: spend.fee,
      createdTx: {
        fee: spend.fee,
        fee_rate: 100,
        transaction_inputs: [
          {
            txhash: 'in-usdt',
            pt_idx: 0,
            subaccount: 0,
            satoshi: spend.usdtInput,
            asset_id: AssetLiquidId.USDt,
          },
          {
            txhash: 'in-lbtc',
            pt_idx: 0,
            subaccount: 0,
            satoshi: spend.lbtcInput,
            asset_id: AssetLiquidId.LBTC,
          },
        ],
      },
    },
  };
  network.emit('broadcast', event);
}

// destroy() also clears the 30-minute pending-spend timers that otherwise keep jest alive.
afterEach(() => walletService.destroy());

describe('balance refresh', () => {
  it('zeroes an asset GDK stops listing and tells subscribers', async () => {
    const { liquid } = await startWallet(FUNDED);
    const onBalance = jest.fn();
    walletService.on(WalletEvent.BALANCE_UPDATED, onBalance);

    liquid.balance = { [AssetLiquidId.LBTC]: FUNDED[AssetLiquidId.LBTC] };
    await walletService.refresh();

    expect(walletService.getBalance(AssetId.USDT_LIQUID)).toEqual(EMPTY_BALANCE);
    expect(onBalance).toHaveBeenCalled();
  });

  it('keeps a swept asset at zero once GDK applies the send', async () => {
    const usdt = 137_690_827;
    const lbtc = 562;
    const fee = 38;
    const { liquid } = await startWallet({
      [AssetLiquidId.LBTC]: lbtc,
      [AssetLiquidId.USDt]: usdt,
    });
    expect(walletService.getBalance(AssetId.USDT_LIQUID)?.spendable).toBe(usdt);

    liquid.balance = { [AssetLiquidId.LBTC]: 0 };
    broadcastUsdtSend(liquid, { amount: usdt, fee, usdtInput: usdt, lbtcInput: lbtc });
    expect(walletService.getBalance(AssetId.USDT_LIQUID)?.displayBalance).toBe(0);

    await walletService.refresh();
    expect(walletService.getBalance(AssetId.USDT_LIQUID)).toEqual(EMPTY_BALANCE);
    expect(walletService.getBalance(AssetId.LBTC)).toEqual({
      spendable: 0,
      displayBalance: lbtc - fee,
    });
  });

  it.each(['liquid', 'bitcoin'] as const)(
    'keeps the previous balances when the %s leg fails',
    async leg => {
      const networks = await startWallet(FUNDED);

      networks[leg].balance = null;
      await walletService.refresh();

      expect(walletService.getBalance(AssetId.USDT_LIQUID)?.spendable).toBe(
        FUNDED[AssetLiquidId.USDt],
      );
      expect(walletService.getBalance(AssetId.BTC)?.spendable).toBe(BTC_BALANCE);
    },
  );
});

describe('transaction fetch', () => {
  it('lists each transaction once when two fetches overlap', async () => {
    await databaseService.initialize();
    const liquid = new FakeNetwork({});
    const bitcoin = new FakeNetwork({ [AssetLiquidId.BTC]: BTC_BALANCE });
    const tx = (txhash: string, block_height: number) => ({
      txhash,
      block_height,
      satoshi: { [AssetLiquidId.BTC]: 1000 },
    });
    jest
      .spyOn(bitcoin, 'getTransactions')
      .mockResolvedValue([tx('pending', 0), tx('confirmed', 100)] as never[]);

    // initialize() starts a fetch of its own; refresh() overlaps it.
    walletService.initialize(liquid.asNetworkService(), bitcoin.asNetworkService(), 'test-wallet');
    await walletService.refresh();

    const listed = walletService.getTransactions(AssetId.BTC).map(t => t.txhash);
    expect(listed.sort()).toEqual(['confirmed', 'pending']);
  });
});
