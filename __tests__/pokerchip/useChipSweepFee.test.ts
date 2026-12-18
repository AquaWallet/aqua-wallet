import { renderHook, waitFor } from '@testing-library/react-native';

import { MEMPOOL_API_URL } from '../../src/services/fee/constants';
import { feeEstimateService } from '../../src/services/fee/FeeEstimateService';
import { lwkService } from '../../src/services/lwk/LwkService';
import {
  useChipSweepFee,
  type UseChipSweepFeeParams,
} from '../../src/services/pokerchip/hooks/useChipSweepFee';
import { installFetchStub } from '../kit/fakes/fetchStub';
import {
  lwkMocks as mocks,
  NATIVE_SIGNED,
  openWallet,
  scriptLiquidSweepBuilds,
  WALLET_ID,
} from '../kit/lwkWallet';
import { BITCOIN_P2WPKH, LIQUID_CONFIDENTIAL_P2WPKH } from '../kit/vectors/addresses';
import { chip, dummyChipKey, liquidChip } from './chip.helper';

const renderFee = async (params: UseChipSweepFeeParams) =>
  await renderHook(() => useChipSweepFee(params));

beforeEach(async () => {
  await lwkService.reset();
  feeEstimateService.reset();
});

describe('useChipSweepFee', () => {
  it('lets the user choose a Bitcoin fee from the rates, leaving the Liquid wallet alone', async () => {
    await openWallet({ synced: false, viaMnemonic: false });
    installFetchStub().on(MEMPOOL_API_URL, { json: { halfHourFee: 2, fastestFee: 5 } });

    const { result } = await renderFee({
      chip: chip(10_000),
      key: dummyChipKey(),
      destination: BITCOIN_P2WPKH.value,
      walletId: WALLET_ID,
      frozen: false,
    });
    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(result.current).toMatchObject({
      feeAmount: 220,
      received: 9_780,
      choice: { vsize: 110 },
    });
    expect(mocks.electrum.fullScanAsync).not.toHaveBeenCalled();
    expect(mocks.wollet.buildChipSweepTxAsync).not.toHaveBeenCalled();
  });

  it('quotes a Liquid chip from a dry build, fetching no fee rates', async () => {
    await openWallet({ synced: true, viaMnemonic: false });
    const swept = liquidChip(100_000_000);
    const explorer = installFetchStub();
    scriptLiquidSweepBuilds(explorer, swept.utxos, NATIVE_SIGNED);

    const { result } = await renderFee({
      chip: swept,
      key: dummyChipKey(),
      destination: LIQUID_CONFIDENTIAL_P2WPKH.value,
      walletId: WALLET_ID,
      frozen: false,
    });
    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(result.current).toMatchObject({ feeAmount: 47, choice: undefined });
    explorer.assertNeverCalled(MEMPOOL_API_URL);
  });
});
