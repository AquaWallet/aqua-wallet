import { EsploraUnavailableError } from '../../src/services/esplora/esploraErrors';
import { lwkService } from '../../src/services/lwk/LwkService';
import { buildLiquidSweep } from '../../src/services/pokerchip/liquidSweep';
import type { ChipUtxo } from '../../src/services/pokerchip/ChipService';
import { ChipUnsupportedScriptTypeError } from '../../src/services/pokerchip/chipErrors';
import { expectNoSecretsLogged, secretEncodings } from '../kit/helpers';
import { installFetchStub } from '../kit/fakes/fetchStub';
import {
  liquidParentHexUrl,
  lwkMocks as mocks,
  mockNativeChipSweep,
  NATIVE_SIGNED,
  openWallet,
  scriptLiquidSweepBuilds,
  SIGNED_SWEEP,
  WALLET_ID,
} from '../kit/lwkWallet';
import { dummyChipKey } from './chip.helper';

const TXID_A = 'a'.repeat(64);
const TXID_B = 'b'.repeat(64);
const HEX_A = '0200aa';
const HEX_B = '0200bb';
const DESTINATION = 'lq1qq-destination'; // the mock never parses it

const utxo = (txid: string, vout: number): ChipUtxo => ({
  txid,
  vout,
  value: 1000,
  confirmed: true,
});

// Neither grouped by transaction nor sorted by output index, so only inputs that follow the
// order of the outputs match.
const UTXOS = [utxo(TXID_A, 1), utxo(TXID_B, 0), utxo(TXID_A, 0)];

beforeEach(async () => {
  await lwkService.reset();
  jest.clearAllMocks();
  await openWallet({ synced: true, viaMnemonic: false });
});

describe('buildLiquidSweep', () => {
  it('fetches each parent transaction once and sweeps every chip output to the destination', async () => {
    const explorer = installFetchStub()
      .on(liquidParentHexUrl(TXID_A), { text: HEX_A })
      .on(liquidParentHexUrl(TXID_B), { text: HEX_B });
    const received = mockNativeChipSweep(NATIVE_SIGNED);
    const key = dummyChipKey();

    await expect(
      buildLiquidSweep({ key, utxos: UTXOS, destination: DESTINATION, walletId: WALLET_ID }),
    ).resolves.toEqual(SIGNED_SWEEP);

    expect(explorer.calls.map(call => call.url).sort()).toEqual([
      liquidParentHexUrl(TXID_A),
      liquidParentHexUrl(TXID_B),
    ]);
    expect(mocks.wollet.buildChipSweepTxAsync).toHaveBeenCalledWith(
      mocks.signer,
      expect.any(ArrayBuffer),
      [
        { txid: TXID_A, txHex: HEX_A, vout: 1 },
        { txid: TXID_B, txHex: HEX_B, vout: 0 },
        { txid: TXID_A, txHex: HEX_A, vout: 0 },
      ],
      DESTINATION,
      0.1,
    );
    expect(received.key).toEqual(dummyChipKey().scalar);
    expect(key).toEqual(dummyChipKey());
    expectNoSecretsLogged(secretEncodings(key.scalar));
  });

  it('hands a wallet short of L-BTC back as a result for the caller to handle', async () => {
    const utxos = [utxo(TXID_A, 0)];
    scriptLiquidSweepBuilds(installFetchStub(), utxos, { tag: 'InsufficientFee' });

    await expect(
      buildLiquidSweep({
        key: dummyChipKey(),
        utxos,
        destination: DESTINATION,
        walletId: WALLET_ID,
      }),
    ).resolves.toEqual({ kind: 'insufficientFee' });
  });

  it('stops before signing when the explorer cannot serve a parent transaction', async () => {
    installFetchStub()
      .on(liquidParentHexUrl(TXID_A), { text: HEX_A })
      .on(liquidParentHexUrl(TXID_B), { status: 503, text: 'busy' });
    const key = dummyChipKey();

    await expect(
      buildLiquidSweep({ key, utxos: UTXOS, destination: DESTINATION, walletId: WALLET_ID }),
    ).rejects.toBeInstanceOf(EsploraUnavailableError);

    expect(mocks.wollet.buildChipSweepTxAsync).not.toHaveBeenCalled();
    expect(key).toEqual(dummyChipKey());
  });

  it.each(['p2pkh', 'p2sh-p2wpkh'] as const)(
    'refuses a %s chip before any request',
    async scriptType => {
      const explorer = installFetchStub();

      await expect(
        buildLiquidSweep({
          key: { ...dummyChipKey(), scriptType },
          utxos: UTXOS,
          destination: DESTINATION,
          walletId: WALLET_ID,
        }),
      ).rejects.toBeInstanceOf(ChipUnsupportedScriptTypeError);

      expect(explorer.calls).toEqual([]);
      expect(mocks.wollet.buildChipSweepTxAsync).not.toHaveBeenCalled();
    },
  );
});
