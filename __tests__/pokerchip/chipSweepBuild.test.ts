import * as bitcoin from 'bitcoinjs-lib';

import { initBitcoinEcc } from '../../src/services/address/initBitcoinEcc';
import { lwkService } from '../../src/services/lwk/LwkService';
import type { ChipChain } from '../../src/services/pokerchip/chipAddress';
import { zeroChipKey } from '../../src/services/pokerchip/chipKey';
import {
  buildChipSweep,
  type BuildChipSweepParams,
  type ChipSweepBuild,
} from '../../src/services/pokerchip/chipSweepBuild';
import { logger } from '../../src/utils/logger';
import { installFetchStub } from '../kit/fakes/fetchStub';
import { expectNoSecretsLogged, secretEncodings } from '../kit/helpers';
import { BITCOIN_P2WPKH, LIQUID_CONFIDENTIAL_P2WPKH } from '../kit/vectors/addresses';
import { NATIVE_SIGNED, openWallet, scriptLiquidSweepBuilds, WALLET_ID } from '../kit/lwkWallet';
import { canonicalChipKey, chip, dummyChipKey, liquidChip } from './chip.helper';

const CHAINS: ChipChain[] = ['bitcoin', 'liquid'];

const PARAMS: Record<ChipChain, () => BuildChipSweepParams> = {
  bitcoin: () => ({
    chip: chip(10_000),
    key: canonicalChipKey(),
    destination: BITCOIN_P2WPKH.value,
    walletId: WALLET_ID,
    feeAmount: 220,
  }),
  liquid: () => ({
    chip: liquidChip(100_000_000),
    key: dummyChipKey(),
    destination: LIQUID_CONFIDENTIAL_P2WPKH.value,
    walletId: WALLET_ID,
    feeAmount: 47,
  }),
};

function prepare(chain: ChipChain): BuildChipSweepParams {
  const params = PARAMS[chain]();
  if (chain === 'liquid') {
    scriptLiquidSweepBuilds(installFetchStub(), params.chip.utxos, NATIVE_SIGNED);
  }
  return params;
}

const expectSigned = (build: ChipSweepBuild) => {
  if (build.kind !== 'signed') throw new Error(`Expected a signed build, got "${build.kind}"`);
  return build;
};

beforeAll(() => initBitcoinEcc());

beforeEach(async () => {
  await lwkService.reset();
  jest.clearAllMocks();
  await openWallet({ synced: true, viaMnemonic: false });
  logger.clearHistory();
});

describe('buildChipSweep', () => {
  it('signs a Bitcoin chip with its own key at the chosen fee, the chip paying it', async () => {
    const build = expectSigned(await buildChipSweep(PARAMS.bitcoin()));

    const tx = bitcoin.Transaction.fromHex(build.hex);
    expect(build.feeAmount).toBe(220);
    expect(tx.outs).toHaveLength(1);
    expect(tx.outs[0].value).toBe(9_780n);
    expect(bitcoin.address.fromOutputScript(tx.outs[0].script)).toBe(BITCOIN_P2WPKH.value);
    expect(tx.getId()).toBe(build.txid);
  });

  it('builds a Liquid chip through LWK, the wallet paying', async () => {
    const params = prepare('liquid');

    await expect(buildChipSweep(params)).resolves.toEqual({
      kind: 'signed',
      hex: 'ab',
      txid: 'cd',
      feeAmount: 47,
    });
  });

  it.each<[ChipSweepBuild['kind'], number]>([
    ['feeRaised', 46],
    ['signed', 47],
  ])('comes back %s when LWK asks 47 against a fee shown as %i', async (kind, shown) => {
    const params = prepare('liquid');

    const build = await buildChipSweep({ ...params, feeAmount: shown });

    expect(build.kind).toBe(kind);
  });

  it('passes a wallet short of L-BTC back as a result', async () => {
    const params = PARAMS.liquid();
    scriptLiquidSweepBuilds(installFetchStub(), params.chip.utxos, { tag: 'InsufficientFee' });

    await expect(buildChipSweep(params)).resolves.toEqual({ kind: 'insufficientFee' });
  });

  it('signs with the key as it was, though the caller zeroes its own while the build waits', async () => {
    const params = PARAMS.liquid();
    const [received] = scriptLiquidSweepBuilds(
      installFetchStub(),
      params.chip.utxos,
      NATIVE_SIGNED,
    );

    const pending = buildChipSweep(params);
    zeroChipKey(params.key);
    await pending;

    expect(received.key).toEqual(dummyChipKey().scalar);
  });

  it.each(CHAINS)("never zeroes the caller's key (%s)", async chain => {
    const params = prepare(chain);
    const original = Uint8Array.from(params.key.scalar);

    await buildChipSweep(params);

    expect(params.key.scalar).toEqual(original);
  });

  it.each([
    ['signs', NATIVE_SIGNED],
    ['fails', new Error('native failure')],
  ])('wipes its own copy of the key once the build %s', async (_outcome, native) => {
    const params = PARAMS.liquid();
    scriptLiquidSweepBuilds(installFetchStub(), params.chip.utxos, native);
    const lwk = jest.spyOn(lwkService, 'buildChipSweep');

    try {
      await Promise.allSettled([buildChipSweep(params)]);

      const { chipKey } = lwk.mock.calls[0][0];
      expect(chipKey).not.toBe(params.key.scalar);
      expect(chipKey).toEqual(new Uint8Array(32));
    } finally {
      lwk.mockRestore();
    }
  });

  it.each(CHAINS)('warns in the log about an unconfirmed chip output (%s)', async chain => {
    const params = prepare(chain);
    const original = Uint8Array.from(params.key.scalar);
    const utxos = params.chip.utxos.map(utxo => ({ ...utxo, confirmed: false }));

    await buildChipSweep({ ...params, chip: { ...params.chip, utxos } });

    expect(logger.getHistory()).toContain('Sweeping 1 unconfirmed output(s)');
    expectNoSecretsLogged(secretEncodings(original));
  });
});
