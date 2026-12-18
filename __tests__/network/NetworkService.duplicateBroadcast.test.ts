import * as bitcoin from 'bitcoinjs-lib';
import * as liquid from 'liquidjs-lib';
import { GdkError } from '../../src/services/gdk/errors';
import { GdkNetworkName } from '../../src/services/gdk/models/GdkConfig';
import { NetworkService } from '../../src/services/network/NetworkService';
import { AssetId } from '../../src/services/wallet/types';
import type { GdkService } from '../../src/services/gdk/GdkService';

jest.mock('../../src/services/gdk/GdkService', () => ({ GdkService: jest.fn() }));
jest.mock('../../src/services/lwk', () => ({ lwkService: { isReady: jest.fn(() => false) } }));

const PREVIOUS_TX_ID = '0102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f20';

describe('NetworkService duplicate broadcast', () => {
  const tx = new bitcoin.Transaction();
  tx.addInput(Buffer.from(PREVIOUS_TX_ID, 'hex').reverse(), 0);

  const sendTransaction = jest.fn();
  const gdk = {
    subscribeToNotifications: jest.fn(() => ({ remove: jest.fn() })),
    sendTransaction,
  } as unknown as GdkService;

  const makeNetwork = () => {
    const network = new NetworkService(gdk, GdkNetworkName.BITCOIN_MAINNET);
    (network as unknown as { sessionId: string }).sessionId = 'test-session';
    return network;
  };

  beforeEach(() => sendTransaction.mockReset());

  it('emits the normal broadcast event and returns the recovered txid', async () => {
    sendTransaction.mockRejectedValue(
      new GdkError('sendrawtransaction RPC error -27: Transaction already in block chain'),
    );
    const network = makeNetwork();
    const onBroadcast = jest.fn();
    network.on('broadcast', onBroadcast);
    const spend = { kind: 'send' as const, assetId: AssetId.BTC, amount: 1000 };

    await expect(network.sendTransaction({ transaction: tx.toHex() }, spend)).resolves.toEqual({
      txhash: tx.getId(),
    });
    expect(onBroadcast).toHaveBeenCalledWith({
      txHash: tx.getId(),
      spend: { ...spend, rawHex: tx.toHex() },
    });
  });

  it('recovers the Liquid txid and emits the broadcast event', async () => {
    const liquidTx = new liquid.Transaction();
    liquidTx.addInput(Buffer.from(PREVIOUS_TX_ID, 'hex').reverse(), 0);
    sendTransaction.mockRejectedValue(
      new GdkError('sendrawtransaction RPC error -27: Transaction already in block chain'),
    );
    const network = new NetworkService(gdk, GdkNetworkName.LIQUID_MAINNET);
    (network as unknown as { sessionId: string }).sessionId = 'test-session';
    const onBroadcast = jest.fn();
    network.on('broadcast', onBroadcast);
    const spend = { kind: 'send' as const, assetId: AssetId.LBTC, amount: 1000 };

    await expect(
      network.sendTransaction({ transaction: liquidTx.toHex() }, spend),
    ).resolves.toEqual({
      txhash: liquidTx.getId(),
    });
    expect(onBroadcast).toHaveBeenCalledWith({
      txHash: liquidTx.getId(),
      spend: { ...spend, rawHex: liquidTx.toHex() },
    });
  });

  it('rejects an unrelated error without emitting a broadcast', async () => {
    const error = new GdkError('bad-txns-inputs-missingorspent');
    sendTransaction.mockRejectedValue(error);
    const network = makeNetwork();
    const onBroadcast = jest.fn();
    network.on('broadcast', onBroadcast);

    await expect(
      network.sendTransaction(
        { transaction: tx.toHex() },
        { kind: 'send', assetId: AssetId.BTC, amount: 1000 },
      ),
    ).rejects.toBe(error);
    expect(onBroadcast).not.toHaveBeenCalled();
  });
});
