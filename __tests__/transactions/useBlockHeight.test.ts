import { EventEmitter } from 'events';
import { renderHook } from '@testing-library/react-native';
import { Asset, AssetId } from '../../src/services/wallet/types';

const BTC_HEIGHT = 900_000;
const LIQUID_HEIGHT = 3_500_000;

class MockNetwork extends EventEmitter {
  constructor(public height: number) {
    super();
  }
  getCurrentBlockHeight() {
    return this.height;
  }
}

const mockBitcoin = new MockNetwork(BTC_HEIGHT);
const mockLiquid = new MockNetwork(LIQUID_HEIGHT);

jest.mock('../../src/services/appService', () => ({
  appService: {
    getBitcoinNetwork: () => mockBitcoin,
    getLiquidNetwork: () => mockLiquid,
    getCurrentBlockHeight: (asset: Asset) =>
      (asset.isLiquidNetwork() ? mockLiquid : mockBitcoin).getCurrentBlockHeight(),
  },
}));

/* eslint-disable @typescript-eslint/no-require-imports */
const { useBlockHeight } = require('../../src/services/transactions/hooks/useBlockHeight');
/* eslint-enable @typescript-eslint/no-require-imports */

const btc = Asset.fromId(AssetId.BTC);
const lbtc = Asset.fromId(AssetId.LBTC);

/** Every value the hook returned, render by render — a one-render stale value must be visible. */
async function renderTracked(initial: Asset) {
  const seen: number[] = [];
  const hook = await renderHook(
    ({ asset }: { asset: Asset }) => {
      const height = useBlockHeight(asset);
      seen.push(height);
      return height;
    },
    { initialProps: { asset: initial } },
  );
  return { ...hook, seen };
}

beforeEach(() => {
  mockBitcoin.height = BTC_HEIGHT;
  mockLiquid.height = LIQUID_HEIGHT;
});

describe('useBlockHeight', () => {
  it('never returns the previous network height after an asset switch', async () => {
    const { rerender, seen } = await renderTracked(btc);
    const switchedAt = seen.length;

    await rerender({ asset: lbtc });

    expect(seen.slice(switchedAt)).toEqual(seen.slice(switchedAt).map(() => LIQUID_HEIGHT));
  });
});
