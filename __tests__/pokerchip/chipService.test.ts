jest.mock('../../src/services/gdk/NativeGdk', () => ({}));
jest.mock('../../src/services/lightning/LnurlService', () => ({ lnurlService: {} }));
jest.mock('../../src/services/swap/lightning', () => ({ getLnSwapClient: jest.fn() }));
jest.mock('../../src/services/price/ExchangeRateService', () => ({
  exchangeRateService: { getCurrentRate: jest.fn() },
}));
jest.mock('../../src/services/wallet/WalletService', () => ({
  walletService: { getBalance: jest.fn() },
}));

import { ChipService, type ChipBalance } from '../../src/services/pokerchip/ChipService';
import { detectChipChain, normalizeChipScan } from '../../src/services/pokerchip/chipAddress';
import {
  ChipBroadcastRejectedError,
  ChipExplorerUnavailableError,
  ChipUnknownAssetError,
  ChipUnreadableAmountError,
  ChipUnsupportedAddressError,
} from '../../src/services/pokerchip/chipErrors';
import { initBitcoinEcc } from '../../src/services/address/initBitcoinEcc';
import { AssetId, AssetLiquidId } from '../../src/services/wallet/types';
import { liquidParentHexUrl } from '../kit/lwkWallet';
import { chip, liquidChip } from './chip.helper';

const BTC_ADDRESS = 'bc1q77xpty0n7d8arl3nnhphzp5m0dyjhumsv7usuc';
const LIQUID_ADDRESS = 'ex1qw508d6qejxtdg4y5r3zarvary0c5xw7kxw5fx4';

const service = new ChipService();

beforeAll(() => initBitcoinEcc());

const originalFetch = global.fetch;
let lastUrl = '';
let lastInit: RequestInit | undefined;

const mockUtxoResponse = (body: unknown, ok = true, status = 200) => {
  global.fetch = jest.fn().mockImplementation((url: string) => {
    lastUrl = url;
    return Promise.resolve({
      ok,
      status,
      statusText: ok ? 'OK' : 'Not Found',
      json: async () => body,
    });
  }) as unknown as typeof fetch;
};

const mockText = (body: string, ok = true, status = 200) => {
  global.fetch = jest.fn().mockImplementation((url: string, init?: RequestInit) => {
    lastUrl = url;
    lastInit = init;
    return Promise.resolve({ ok, status, statusText: '', text: async () => body });
  }) as unknown as typeof fetch;
};

interface OutspendAnswer {
  status: number;
  body: unknown;
}

const requestedUrls: string[] = [];

const mockOutspends = (byIndex: Record<number, OutspendAnswer>) => {
  global.fetch = jest.fn().mockImplementation((url: string) => {
    requestedUrls.push(url);
    const { status, body } = byIndex[Number(url.slice(url.lastIndexOf('/') + 1))];
    return Promise.resolve({
      ok: status === 200,
      status,
      statusText: '',
      json: async () => body,
    });
  }) as unknown as typeof fetch;
};

describe('ChipService', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    global.fetch = originalFetch;
    lastUrl = '';
    requestedUrls.length = 0;
  });

  describe('normalizeChipScan', () => {
    it.each([
      ['bare address', BTC_ADDRESS, BTC_ADDRESS],
      ['lowercase scheme', `bitcoin:${BTC_ADDRESS}`, BTC_ADDRESS],
      ['uppercase scheme', `BITCOIN:${BTC_ADDRESS}`, BTC_ADDRESS],
      ['liquid scheme', `LIQUID:${LIQUID_ADDRESS}`, LIQUID_ADDRESS],
      ['liquidnetwork scheme', `liquidnetwork:${LIQUID_ADDRESS}`, LIQUID_ADDRESS],
      ['BIP21 query dropped', `bitcoin:${BTC_ADDRESS}?amount=0.1&label=chip`, BTC_ADDRESS],
      ['surrounding whitespace', `  ${BTC_ADDRESS}  `, BTC_ADDRESS],
      ['scheme with slashes', `bitcoin://${BTC_ADDRESS}`, BTC_ADDRESS],
    ])('%s', (_name, input, expected) => {
      expect(normalizeChipScan(input)).toBe(expected);
    });
  });

  describe('detectChipChain', () => {
    it('recognises a Bitcoin address', () => {
      expect(detectChipChain(BTC_ADDRESS)).toBe('bitcoin');
    });

    it('recognises a Liquid address', () => {
      expect(detectChipChain(LIQUID_ADDRESS)).toBe('liquid');
    });

    it('returns undefined for anything else', () => {
      expect(detectChipChain('not-an-address')).toBeUndefined();
    });
  });

  describe('explorer endpoint', () => {
    it('uses the bitcoin path for a Bitcoin chip', async () => {
      mockUtxoResponse([]);
      await service.readChip(BTC_ADDRESS);
      expect(lastUrl).toBe(`https://blockstream.info/api/address/${BTC_ADDRESS}/utxo`);
    });

    it('uses the liquid path for a Liquid chip', async () => {
      mockUtxoResponse([]);
      await service.readChip(LIQUID_ADDRESS);
      expect(lastUrl).toBe(`https://blockstream.info/liquid/api/address/${LIQUID_ADDRESS}/utxo`);
    });

    it('returns a browsable explorer link per chain', async () => {
      mockUtxoResponse([]);
      expect((await service.readChip(BTC_ADDRESS)).explorerUrl).toBe(
        `https://blockstream.info/address/${BTC_ADDRESS}`,
      );
      expect((await service.readChip(LIQUID_ADDRESS)).explorerUrl).toBe(
        `https://blockstream.info/liquid/address/${LIQUID_ADDRESS}`,
      );
    });
  });

  describe('readChip', () => {
    it('rejects a code that is not an address', async () => {
      await expect(service.readChip('hello world')).rejects.toBeInstanceOf(
        ChipUnsupportedAddressError,
      );
    });

    it('reports a drained chip as zero rather than an error', async () => {
      mockUtxoResponse([]);
      const result = await service.readChip(`bitcoin:${BTC_ADDRESS}`);

      expect(result.amount).toBe(0);
      expect(result.otherOutputs).toBe(0);
      expect(result.address).toBe(BTC_ADDRESS);
      expect(result.asset.id).toBe(AssetId.BTC);
    });

    it('sums every UTXO instead of bailing when there is more than one', async () => {
      mockUtxoResponse([
        { txid: 'a'.repeat(64), vout: 0, value: 100_000 },
        { txid: 'b'.repeat(64), vout: 1, value: 25_000 },
      ]);
      const result = await service.readChip(BTC_ADDRESS);

      expect(result.amount).toBe(125_000);
      expect(result.otherOutputs).toBe(0);
    });

    it('resolves the Liquid asset and counts only that asset', async () => {
      mockUtxoResponse([
        { txid: 'a'.repeat(64), vout: 0, value: 50_000, asset: AssetLiquidId.LBTC },
        { txid: 'b'.repeat(64), vout: 0, value: 7, asset: AssetLiquidId.USDt },
        { txid: 'c'.repeat(64), vout: 1, value: 1_000, asset: AssetLiquidId.LBTC },
      ]);
      const result = await service.readChip(LIQUID_ADDRESS);

      expect(result.chain).toBe('liquid');
      expect(result.asset.id).toBe(AssetId.LBTC);
      expect(result.amount).toBe(51_000);
      expect(result.otherOutputs).toBe(1);
    });

    it('counts what the sweep leaves behind and drops an entry whose txid is not 64 hex digits', async () => {
      mockUtxoResponse([
        {
          txid: 'a'.repeat(64),
          vout: 0,
          value: 100_000_000,
          asset: AssetLiquidId.USDt,
          status: { confirmed: true },
        },
        { txid: 'b'.repeat(64), vout: 0, value: 1_000, asset: AssetLiquidId.LBTC },
        { txid: 'c'.repeat(64), vout: 0 },
        { txid: 'zz', vout: 0, value: 50_000_000, asset: AssetLiquidId.USDt },
      ]);
      const result = await service.readChip(LIQUID_ADDRESS);

      expect(result.asset.id).toBe(AssetId.USDT_LIQUID);
      expect(result.amount).toBe(100_000_000);
      expect(result.utxos).toEqual([
        { txid: 'a'.repeat(64), vout: 0, value: 100_000_000, confirmed: true },
      ]);
      expect(result.otherOutputs).toBe(3);
    });

    it('rejects a chip holding only assets outside the registry', async () => {
      mockUtxoResponse([{ txid: 'a', vout: 0, value: 1, asset: 'de'.repeat(32) }]);
      await expect(service.readChip(LIQUID_ADDRESS)).rejects.toBeInstanceOf(ChipUnknownAssetError);
    });

    it('skips an unregistered token and reports the supported asset beside it', async () => {
      mockUtxoResponse([
        { txid: 'a'.repeat(64), vout: 0, value: 1, asset: 'de'.repeat(32) },
        { txid: 'b'.repeat(64), vout: 0, value: 42_000, asset: AssetLiquidId.LBTC },
      ]);
      const result = await service.readChip(LIQUID_ADDRESS);

      expect(result.asset.id).toBe(AssetId.LBTC);
      expect(result.amount).toBe(42_000);
      expect(result.otherOutputs).toBe(1);
    });

    it('wraps an explorer timeout', async () => {
      global.fetch = jest
        .fn()
        .mockRejectedValue(
          Object.assign(new Error('Aborted'), { name: 'AbortError' }),
        ) as unknown as typeof fetch;
      await expect(service.readChip(BTC_ADDRESS)).rejects.toBeInstanceOf(
        ChipExplorerUnavailableError,
      );
    });

    it('rejects a chip whose outputs are confidential', async () => {
      mockUtxoResponse([{ txid: 'a', vout: 0 }]);
      await expect(service.readChip(LIQUID_ADDRESS)).rejects.toBeInstanceOf(
        ChipUnreadableAmountError,
      );
    });

    it('wraps an explorer HTTP failure', async () => {
      mockUtxoResponse(null, false, 502);
      await expect(service.readChip(BTC_ADDRESS)).rejects.toBeInstanceOf(
        ChipExplorerUnavailableError,
      );
    });

    it('wraps a non-array explorer body', async () => {
      mockUtxoResponse({ error: 'nope' });
      await expect(service.readChip(BTC_ADDRESS)).rejects.toBeInstanceOf(
        ChipExplorerUnavailableError,
      );
    });

    it('wraps a network failure', async () => {
      global.fetch = jest.fn().mockRejectedValue(new Error('Network request failed'));
      await expect(service.readChip(BTC_ADDRESS)).rejects.toBeInstanceOf(
        ChipExplorerUnavailableError,
      );
    });

    it('returns the outputs behind the balance, so a fee can be sized', async () => {
      mockUtxoResponse([
        { txid: 'a'.repeat(64), vout: 0, value: 60_000, status: { confirmed: true } },
        { txid: 'b'.repeat(64), vout: 2, value: 65_000, status: { confirmed: false } },
      ]);
      const result = await service.readChip(BTC_ADDRESS);

      expect(result.amount).toBe(125_000);
      expect(result.utxos).toEqual([
        { txid: 'a'.repeat(64), vout: 0, value: 60_000, confirmed: true },
        { txid: 'b'.repeat(64), vout: 2, value: 65_000, confirmed: false },
      ]);
      expect(result.otherOutputs).toBe(0);
    });

    it('drops an output the sweep could not spend anyway, balance included', async () => {
      mockUtxoResponse([
        { txid: 'a'.repeat(64), vout: 0, value: 1_000, status: { confirmed: true } },
        { vout: 1, value: 2_000 },
      ]);
      const result = await service.readChip(BTC_ADDRESS);

      // Counting an output the sweep will not spend would promise more than it can pay.
      expect(result.amount).toBe(1_000);
      expect(result.utxos).toHaveLength(1);
      expect(result.otherOutputs).toBe(1);
    });
  });

  describe('isChipSwept', () => {
    const SPENT: OutspendAnswer = {
      status: 200,
      body: { spent: true, txid: 'e'.repeat(64), vin: 0, status: { confirmed: false } },
    };
    const UNSPENT: OutspendAnswer = { status: 200, body: { spent: false } };
    // Esplora answers an output of a transaction it does not know exactly as an unspent one.
    const UNKNOWN_PARENT: OutspendAnswer = { status: 200, body: { spent: false } };

    describe.each([
      ['a Bitcoin chip', (inputs: number) => chip(10_000, inputs), 'https://blockstream.info/api'],
      [
        'a Liquid chip',
        (inputs: number) => liquidChip(100_000_000, inputs),
        'https://blockstream.info/liquid/api',
      ],
    ])('%s', (_label, holding, base) => {
      const outspendUrls = ({ utxos }: ChipBalance) =>
        utxos.map(({ txid, vout }) => `${base}/tx/${txid}/outspend/${vout}`);

      it.each<[string, number, Record<number, OutspendAnswer>, boolean]>([
        ['is swept once every swept output is spent', 2, { 0: SPENT, 1: SPENT }, true],
        [
          'is not swept while one of two swept outputs is unspent',
          2,
          { 0: SPENT, 1: UNSPENT },
          false,
        ],
        [
          'is not swept when the explorer does not know the funding transaction',
          1,
          { 0: UNKNOWN_PARENT },
          false,
        ],
        [
          'is swept though another output of the same funding transaction is unspent',
          1,
          { 0: SPENT, 1: UNSPENT },
          true,
        ],
      ])('%s, asking only about the swept outputs', async (_case, inputs, byIndex, expected) => {
        const swept = holding(inputs);
        mockOutspends(byIndex);

        await expect(service.isChipSwept(swept)).resolves.toBe(expected);
        expect(requestedUrls).toEqual(outspendUrls(swept));
      });

      it.each<[string, OutspendAnswer]>([
        ['answers with an HTTP error', { status: 503, body: 'Service Unavailable' }],
        ['answers without a spent flag', { status: 200, body: { txid: 'e'.repeat(64) } }],
      ])('rejects when the explorer %s', async (_case, answer) => {
        const swept = holding(1);
        mockOutspends({ 0: answer });

        await expect(service.isChipSwept(swept)).rejects.toBeInstanceOf(
          ChipExplorerUnavailableError,
        );
        expect(requestedUrls).toEqual(outspendUrls(swept));
      });
    });
  });

  describe('fetchTxHex', () => {
    const TXID = 'a'.repeat(64);

    it.each([
      ['liquid', liquidParentHexUrl(TXID)],
      ['bitcoin', `https://blockstream.info/api/tx/${TXID}/hex`],
    ] as const)('fetches a parent transaction from the %s explorer', async (chain, url) => {
      mockText('0200AB\n');

      await expect(service.fetchTxHex(TXID, chain)).resolves.toBe('0200ab');
      expect(lastUrl).toBe(url);
      expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['an HTTP error', 404, 'Not Found'],
      ['a body that is not hex', 200, '<html>busy</html>'],
      ['an even-length body that is not hex', 200, 'busy'],
      ['a body that stops mid-byte', 200, '0200a'],
      ['an empty body', 200, ''],
    ])('reports %s as the explorer being unavailable', async (_label, status, body) => {
      mockText(body, status === 200, status);

      await expect(service.fetchTxHex(TXID, 'liquid')).rejects.toBeInstanceOf(
        ChipExplorerUnavailableError,
      );
    });

    it.each([
      ['a network failure', new Error('Network request failed')],
      ['a timeout', Object.assign(new Error('Aborted'), { name: 'AbortError' })],
    ])('reports %s as the explorer being unavailable', async (_label, failure) => {
      global.fetch = jest.fn().mockRejectedValue(failure) as unknown as typeof fetch;

      await expect(service.fetchTxHex(TXID, 'liquid')).rejects.toBeInstanceOf(
        ChipExplorerUnavailableError,
      );
    });

    it('reports a body that fails to arrive as the explorer being unavailable', async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        statusText: '',
        text: () => Promise.reject(new Error('Network request failed')),
      }) as unknown as typeof fetch;

      await expect(service.fetchTxHex(TXID, 'liquid')).rejects.toBeInstanceOf(
        ChipExplorerUnavailableError,
      );
    });

    it('keeps the HTTP status as the copyable detail', async () => {
      mockText('Not Found', false, 404);

      const error = await service.fetchTxHex(TXID, 'liquid').catch((e: unknown) => e);

      expect((error as ChipExplorerUnavailableError).toLocalizedDetail()).toBe('HTTP 404');
    });
  });

  describe('broadcast', () => {
    it('POSTs the raw hex and returns the txid', async () => {
      const txid = 'c'.repeat(64);
      mockText(`${txid}\n`);

      await expect(service.broadcast('0200000001deadbeef', 'bitcoin')).resolves.toBe(txid);
      expect(lastUrl).toBe('https://blockstream.info/api/tx');
      expect(lastInit?.method).toBe('POST');
      expect(lastInit?.body).toBe('0200000001deadbeef');
    });

    it("surfaces the node's own rejection reason as a copyable detail", async () => {
      mockText('sendrawtransaction RPC error -26: min relay fee not met', false, 400);

      const error = await service.broadcast('00', 'bitcoin').catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ChipBroadcastRejectedError);
      expect((error as ChipBroadcastRejectedError).toLocalizedDetail()).toBe(
        'sendrawtransaction RPC error -26: min relay fee not met',
      );
    });

    it('uses the liquid namespace for a Liquid chip', async () => {
      mockText('d'.repeat(64));
      await service.broadcast('00', 'liquid');
      expect(lastUrl).toBe('https://blockstream.info/liquid/api/tx');
    });

    it('reports an unreachable explorer rather than a rejection', async () => {
      global.fetch = jest.fn().mockRejectedValue(new Error('Network request failed'));
      await expect(service.broadcast('00', 'bitcoin')).rejects.toBeInstanceOf(
        ChipExplorerUnavailableError,
      );
    });

    // Only the node can say it refused a transaction. Anything else in front of it answering
    // instead leaves the sweep's fate open, which the caller settles by reading the chip again.
    it.each([
      ['a gateway error', 502, '<html><body><h1>502 Bad Gateway</h1></body></html>'],
      ['a server error', 500, 'Internal Server Error'],
      ['an unavailable service', 503, ''],
      ["a proxy's own page", 403, '<!DOCTYPE html><title>Access denied</title>'],
      ['a 400 the node did not write', 400, '<html><body>Bad Request</body></html>'],
      ['a server error quoting the node', 500, 'sendrawtransaction RPC error -28: Loading'],
    ])(
      'reports %s as the explorer being unavailable, not a refusal',
      async (_label, status, body) => {
        mockText(body, false, status);

        const error = await service.broadcast('00', 'bitcoin').catch((e: unknown) => e);

        expect(error).toBeInstanceOf(ChipExplorerUnavailableError);
        expect((error as ChipExplorerUnavailableError).toLocalizedDetail()).toBe(`HTTP ${status}`);
      },
    );

    it('reports a timed-out broadcast as the explorer being unavailable', async () => {
      global.fetch = jest
        .fn()
        .mockRejectedValue(
          Object.assign(new Error('Aborted'), { name: 'AbortError' }),
        ) as unknown as typeof fetch;

      const error = await service.broadcast('00', 'bitcoin').catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ChipExplorerUnavailableError);
      expect((error as ChipExplorerUnavailableError).toLocalizedDetail()).toMatch(/timed out/);
    });
  });
});
