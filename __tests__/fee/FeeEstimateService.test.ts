import feeEstimateService from '../../src/services/fee/FeeEstimateService';
import { FEE_CACHE_DURATION_MS, MEMPOOL_API_URL } from '../../src/services/fee/constants';
import { TransactionPriority } from '../../src/services/fee/types';
import { installFetchStub, type FetchReply } from '../kit/fakes/fetchStub';

const rates = (economy: number, standard: number, priority: number, minimum: number) => ({
  [TransactionPriority.ECONOMY]: economy,
  [TransactionPriority.STANDARD]: standard,
  [TransactionPriority.PRIORITY]: priority,
  minimum,
});

const BLOCKSTREAM_API_URL = 'https://blockstream.info/api/fee-estimates';
const MEMPOOL_DOWN: FetchReply = { status: 503 };

describe('FeeEstimateService.getBitcoinFeeRates', () => {
  beforeEach(() => feeEstimateService.reset());

  it.each<{ name: string; mempool: FetchReply; blockstream?: FetchReply; expected: object }>([
    {
      name: 'maps mempool: Economy = hourFee, Standard = halfHourFee, Priority = fastestFee',
      mempool: {
        json: { fastestFee: 20, halfHourFee: 12, hourFee: 8, economyFee: 3, minimumFee: 2 },
      },
      expected: rates(8, 12, 20, 2),
    },
    {
      name: 'floors mempool rates below 1 Sat/vB and malformed ones at 1 Sat/vB',
      mempool: {
        json: { fastestFee: 0.5, halfHourFee: 'x', hourFee: null, economyFee: 3, minimumFee: NaN },
      },
      expected: rates(1, 1, 1, 1),
    },
    {
      name: 'falls back to Blockstream targets 6 / 3 / 1 / 1008 when mempool fails',
      mempool: MEMPOOL_DOWN,
      blockstream: { json: { '1': 25, '3': 14, '6': 9, '144': 4, '1008': 2 } },
      expected: rates(9, 14, 25, 2),
    },
    {
      name: 'floors a Blockstream target missing from the reply at 1 Sat/vB',
      mempool: MEMPOOL_DOWN,
      blockstream: { json: { '1': 25, '3': 14 } },
      expected: rates(1, 14, 25, 1),
    },
  ])('$name', async ({ mempool, blockstream, expected }) => {
    const stub = installFetchStub().on(MEMPOOL_API_URL, mempool);
    if (blockstream) stub.on(BLOCKSTREAM_API_URL, blockstream);

    await expect(feeEstimateService.getBitcoinFeeRates()).resolves.toEqual(expected);
  });

  it('rejects when both sources fail and no rates were ever fetched', async () => {
    installFetchStub().on(MEMPOOL_API_URL, MEMPOOL_DOWN).on(BLOCKSTREAM_API_URL, { status: 500 });

    await expect(feeEstimateService.getBitcoinFeeRates()).rejects.toThrow(
      'Failed to fetch fee rates from all sources',
    );
  });

  it('keeps the last fetched rates when both sources fail after they expire', async () => {
    jest.useFakeTimers({ doNotFake: ['setTimeout', 'clearTimeout'] });
    try {
      const stub = installFetchStub()
        .on(
          MEMPOOL_API_URL,
          { json: { fastestFee: 20, halfHourFee: 12, hourFee: 8, economyFee: 3, minimumFee: 2 } },
          MEMPOOL_DOWN,
        )
        .on(BLOCKSTREAM_API_URL, { status: 500 });
      await feeEstimateService.getBitcoinFeeRates();

      jest.advanceTimersByTime(FEE_CACHE_DURATION_MS + 1);

      await expect(feeEstimateService.getBitcoinFeeRates()).resolves.toEqual(rates(8, 12, 20, 2));
      expect(stub.calls.map(call => call.url)).toEqual([
        MEMPOOL_API_URL,
        MEMPOOL_API_URL,
        BLOCKSTREAM_API_URL,
      ]);
    } finally {
      jest.useRealTimers();
    }
  });
});
