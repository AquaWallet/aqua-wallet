// The LWK TurboModule is not registered under jest; importing it throws.
jest.mock('aqua-neo-lwk', () => ({}));

import { act, renderHook } from '@testing-library/react-native';

import { walletService } from '../../src/services/wallet/WalletService';
import { useWallet } from '../../src/services/wallet/hooks/useWallet';
import { AssetId, AssetLiquidId } from '../../src/services/wallet/types';
import { FakeNetwork } from '../kit/fakes/fakeNetwork';

function startWallet(walletId: string, liquid: FakeNetwork): Promise<unknown> {
  const bitcoin = new FakeNetwork({ [AssetLiquidId.BTC]: 0 });
  walletService.initialize(liquid.asNetworkService(), bitcoin.asNetworkService(), walletId);
  return walletService.refresh();
}

afterEach(() => walletService.destroy());

describe('useWallet held assets', () => {
  it('keeps the last held set while a switched-to wallet loads its balances', async () => {
    await startWallet('wallet-a', new FakeNetwork({ [AssetLiquidId.EURx]: 500 }));
    const { result } = await renderHook(() => useWallet());
    expect(result.current.heldAssetIds.has(AssetId.EURX)).toBe(true);

    let releaseBalances!: () => void;
    const balancesArrive = new Promise<void>(resolve => (releaseBalances = resolve));
    const walletB = new FakeNetwork({ [AssetLiquidId.DePix]: 700 });
    walletB.getBalance = () => balancesArrive.then(() => walletB.balance);

    let loaded!: Promise<unknown>;
    await act(async () => {
      loaded = startWallet('wallet-b', walletB);
    });
    expect(result.current.isLoading).toBe(true);
    expect(result.current.heldAssetIds.has(AssetId.EURX)).toBe(true);

    await act(async () => {
      releaseBalances();
      await loaded;
    });
    expect(result.current.isLoading).toBe(false);
    expect([...result.current.heldAssetIds]).toEqual([AssetId.DEPIX]);
  });
});
