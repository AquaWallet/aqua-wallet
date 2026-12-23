import { act, renderHook } from '@testing-library/react-native';

import { EsploraBroadcastRejectedError } from '../../src/services/esplora/esploraErrors';
import { initBitcoinEcc } from '../../src/services/address/initBitcoinEcc';
import { databaseService, TABLES } from '../../src/services/database';
import { LwkErrorType, LwkServiceError } from '../../src/services/lwk/LwkError';
import { lwkService } from '../../src/services/lwk/LwkService';
import type { ChipBalance } from '../../src/services/pokerchip/ChipService';
import type { ChipChain } from '../../src/services/pokerchip/chipAddress';
import {
  ChipSweepFeeRaisedError,
  ChipSweepInsufficientFeeError,
} from '../../src/services/pokerchip/chipErrors';
import type { ChipKey } from '../../src/services/pokerchip/chipKey';
import { buildSweep } from '../../src/services/pokerchip/chipSweep';
import {
  useChipSweep,
  type ChipSweepStatus,
  type UseChipSweepParams,
} from '../../src/services/pokerchip/hooks/useChipSweep';
import { transactionMetadataStorage } from '../../src/services/transactions/TransactionMetadataStorage';
import { TransactionMetadataType } from '../../src/services/transactions/types';
import { logger } from '../../src/utils/logger';
import { installFetchStub, type FetchReply, type FetchStub } from '../kit/fakes/fetchStub';
import { expectNoSecretsLogged, secretEncodings, withRealDatabase } from '../kit/helpers';
import {
  lwkMocks as mocks,
  NATIVE_SIGNED,
  nativeSigned,
  openWallet,
  scriptLiquidSweepBuilds,
  uniffiError,
  WALLET_ID,
} from '../kit/lwkWallet';
import { BITCOIN_P2WPKH, LIQUID_CONFIDENTIAL_P2WPKH } from '../kit/vectors/addresses';
import { canonicalChipKey, chip, dummyChipKey, liquidChip } from './chip.helper';

const CHAINS: ChipChain[] = ['bitcoin', 'liquid'];

interface Scenario {
  chip: ChipBalance;
  key: ChipKey;
  destination: string;
  feeAmount: number;
  built: { hex: string; txid: string };
  broadcast: RegExp;
  outspend: RegExp;
}

const SCENARIOS: Record<ChipChain, () => Scenario> = {
  bitcoin: () => {
    const swept = chip(10_000);
    const key = canonicalChipKey();
    const destination = BITCOIN_P2WPKH.value;
    const { hex, txid } = buildSweep({ key, utxos: swept.utxos, destination, feeAmount: 220 });
    return {
      chip: swept,
      key,
      destination,
      feeAmount: 220,
      built: { hex, txid },
      broadcast: /blockstream\.info\/api\/tx$/,
      outspend: /blockstream\.info\/api\/tx\/[0-9a-f]{64}\/outspend\/\d+$/,
    };
  },
  liquid: () => ({
    chip: liquidChip(100_000_000),
    key: dummyChipKey(),
    destination: LIQUID_CONFIDENTIAL_P2WPKH.value,
    feeAmount: 47,
    built: { hex: NATIVE_SIGNED.inner.txHex, txid: NATIVE_SIGNED.inner.txid },
    broadcast: /\/liquid\/api\/tx$/,
    outspend: /\/liquid\/api\/tx\/[0-9a-f]{64}\/outspend\/\d+$/,
  }),
};

type Prepared = Scenario & { explorer: FetchStub };

function prepare(chain: ChipChain, builds: unknown[] = [NATIVE_SIGNED]): Prepared {
  const scenario = SCENARIOS[chain]();
  const explorer = installFetchStub();
  if (chain === 'liquid') scriptLiquidSweepBuilds(explorer, scenario.chip.utxos, ...builds);
  return { ...scenario, explorer };
}

async function renderSweep(s: Scenario, overrides: Partial<UseChipSweepParams> = {}) {
  return await renderHook(() =>
    useChipSweep({
      chip: s.chip,
      key: s.key,
      destination: s.destination,
      walletId: WALLET_ID,
      note: 'poker',
      ...overrides,
    }),
  );
}

type Hook = Awaited<ReturnType<typeof renderSweep>>['result'];
const sweep = (result: Hook, s: Scenario) => act(() => result.current.sweep(s.feeAmount));

const broadcasts = (s: Prepared) =>
  s.explorer.calls
    .filter(call => call.method === 'POST' && s.broadcast.test(call.url))
    .map(call => call.body);
const rereads = (s: Prepared) => s.explorer.calls.filter(call => s.outspend.test(call.url));

const labelOf = async (txid: string) =>
  (await transactionMetadataStorage.getByTxHashes([txid], WALLET_ID)).get(txid);
const labelRows = () => databaseService.query(`SELECT tx_hash FROM ${TABLES.transactionMetadata}`);

function watchLabelsAtBroadcast(): string[][] {
  const seen: string[][] = [];
  const explorerFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    if (init?.method === 'POST') seen.push((await labelRows()).map(row => String(row.tx_hash)));
    return explorerFetch(input, init);
  };
  return seen;
}

const accepted = (s: Scenario): FetchReply => ({ text: s.built.txid });
const unavailable: FetchReply = { status: 503, text: 'Service Unavailable' };
const nodeSays = (reason: string): FetchReply => ({
  status: 400,
  text: `sendrawtransaction RPC error ${reason}`,
});
const refusal = nodeSays('-26: min relay fee not met');

const spent: FetchReply = {
  json: { spent: true, txid: 'e'.repeat(64), vin: 0, status: { confirmed: false } },
};
const unspent: FetchReply = { json: { spent: false } };

withRealDatabase();

beforeAll(() => initBitcoinEcc());

beforeEach(async () => {
  await lwkService.reset();
  jest.clearAllMocks();
  mocks.wollet.buildChipSweepTxAsync.mockReset();
  await openWallet({ synced: true, viaMnemonic: false });
  logger.clearHistory();
});

describe('useChipSweep', () => {
  it.each(CHAINS)('labels the %s sweep a chip sweep and succeeds', async chain => {
    const s = prepare(chain);
    s.explorer.on(s.broadcast, accepted(s));
    const original = Uint8Array.from(s.key.scalar);
    const { result } = await renderSweep(s);

    await sweep(result, s);

    expect(result.current.status).toBe('succeeded');
    expect(result.current.txid).toBe(s.built.txid);
    expect(broadcasts(s)).toEqual([s.built.hex]);
    const labels = await transactionMetadataStorage.getByTxHashes([s.built.txid], WALLET_ID);
    expect([...labels.values()]).toMatchObject([
      {
        txHash: s.built.txid,
        walletId: WALLET_ID,
        txType: TransactionMetadataType.CHIP_SWEEP,
        assetId: s.chip.asset.id,
        network: chain,
        note: 'poker',
      },
    ]);
    expectNoSecretsLogged(secretEncodings(original));
    const broadcastLines = logger
      .getEntries()
      .filter(entry => entry.message === `Chip sweep broadcast: ${s.built.txid}`);
    expect(broadcastLines).toEqual([expect.objectContaining({ context: 'useChipSweep' })]);
  });

  it("fails with the node's refusal, the label already written", async () => {
    const s = prepare('bitcoin');
    s.explorer.on(s.broadcast, refusal);
    const { result } = await renderSweep(s);

    await sweep(result, s);

    expect(result.current.status).toBe('failed');
    expect(result.current.error).toBeInstanceOf(EsploraBroadcastRejectedError);
    expect(await labelOf(s.built.txid)).toBeDefined();
    expect(rereads(s)).toEqual([]);
    expect(logger.getHistory()).not.toContain('Chip sweep broadcast');

    await act(() => result.current.dismissFailure());
    expect(result.current.status).toBe('idle');
    expect(result.current.error).toBeUndefined();
  });

  it('has written the label by the time the broadcast leaves', async () => {
    const s = prepare('bitcoin');
    s.explorer.on(s.broadcast, accepted(s));
    const labelsWhenSent = watchLabelsAtBroadcast();
    const { result } = await renderSweep(s);

    await sweep(result, s);

    expect(labelsWhenSent).toEqual([[s.built.txid]]);
  });

  it.each<[string, ChipSweepStatus, FetchReply, FetchReply | null, boolean]>([
    ['a 503 and the swept output spent', 'succeeded', unavailable, spent, false],
    ['a 503 and the swept output still unspent', 'failed', unavailable, unspent, false],
    ['a 503 and an explorer that cannot be read', 'failed', unavailable, unavailable, false],
    [
      'a 503 and the swept output spent while a new one arrived',
      'succeeded',
      unavailable,
      spent,
      false,
    ],
    [
      'the node reporting spent inputs',
      'succeeded',
      nodeSays('-25: bad-txns-inputs-missingorspent'),
      spent,
      false,
    ],
    [
      'the node reporting a conflicting spend',
      'succeeded',
      nodeSays('-26: txn-mempool-conflict'),
      spent,
      false,
    ],
    [
      'the node reporting the sweep already mined',
      'succeeded',
      nodeSays('-27: transaction already in block chain'),
      null,
      true,
    ],
  ])('after %s, the sweep ends %s', async (_label, status, node, reread, knowsTxid) => {
    const s = prepare('bitcoin');
    s.explorer.on(s.broadcast, node);
    if (reread) s.explorer.on(s.outspend, reread);
    const { result } = await renderSweep(s);

    await sweep(result, s);

    expect(result.current.status).toBe(status);
    expect(result.current.txid).toBe(knowsTxid ? s.built.txid : undefined);
    expect(rereads(s)).toHaveLength(reread ? 1 : 0);
    expect(await labelOf(s.built.txid)).toBeDefined();
    const unreadable = logger
      .getEntries()
      .filter(entry => entry.level === 'WARN' && entry.message.startsWith('Could not re-read'));
    expect(unreadable).toHaveLength(reread === unavailable ? 1 : 0);
  });

  it.each<[string, unknown, new () => Error]>([
    ['a wallet that cannot pay the fee', { tag: 'InsufficientFee' }, ChipSweepInsufficientFeeError],
    [
      'a build costing more than the fee shown',
      nativeSigned({ fee: 48n }),
      ChipSweepFeeRaisedError,
    ],
  ])(
    'refuses %s, recording, sending, re-reading and retrying nothing',
    async (_label, build, expected) => {
      const s = prepare('liquid', [build]);
      const { result } = await renderSweep(s);

      await sweep(result, s);

      expect(result.current).toMatchObject({ status: 'failed', canRetry: false });
      expect(result.current.error).toBeInstanceOf(expected);
      expect(await labelRows()).toEqual([]);
      s.explorer.assertNeverCalled(/\/api\/tx$/);
      s.explorer.assertNeverCalled(s.outspend);

      await act(() => result.current.retry());
      expect(mocks.wollet.buildChipSweepTxAsync).toHaveBeenCalledTimes(1);

      await act(() => result.current.dismissFailure());
      expect(result.current).toMatchObject({ status: 'idle', canRetry: true });
    },
  );

  it('fails a Liquid build that LWK refuses, recording, sending and re-reading nothing', async () => {
    const s = prepare('liquid', [uniffiError('chip sweep: boom')]);
    const { result } = await renderSweep(s);

    await sweep(result, s);

    expect(result.current.status).toBe('failed');
    expect(result.current.error).toBeInstanceOf(LwkServiceError);
    expect(result.current.error).toMatchObject({ type: LwkErrorType.CHIP_SWEEP_FAILED });
    expect(await labelRows()).toEqual([]);
    s.explorer.assertNeverCalled(/\/api\/tx$/);
    s.explorer.assertNeverCalled(s.outspend);
  });

  it.each(CHAINS)('runs one sweep when started twice before it settles (%s)', async chain => {
    const s = prepare(chain, [NATIVE_SIGNED, nativeSigned({ txHex: 'ef', txid: '01' })]);
    s.explorer.on(s.broadcast, accepted(s), accepted(s));
    const { result } = await renderSweep(s);

    await act(() =>
      Promise.all([result.current.sweep(s.feeAmount), result.current.sweep(s.feeAmount)]),
    );

    expect(broadcasts(s)).toEqual([s.built.hex]);
    expect(await labelRows()).toHaveLength(1);
    expect(result.current).toMatchObject({ status: 'succeeded', txid: s.built.txid });
  });

  describe('retry', () => {
    it('signs a Bitcoin sweep again at the last fee, to the same bytes', async () => {
      const s = prepare('bitcoin');
      s.explorer.on(s.broadcast, refusal, accepted(s));
      const { result } = await renderSweep(s);

      await sweep(result, s);
      await act(() => result.current.retry());

      expect(broadcasts(s)).toEqual([s.built.hex, s.built.hex]);
      expect(result.current.status).toBe('succeeded');
    });

    it('builds a Liquid retry afresh, a second transaction that competes with the first', async () => {
      const first = NATIVE_SIGNED.inner;
      const second = { ...first, txHex: 'ef', txid: '01' };
      const s = prepare('liquid', [NATIVE_SIGNED, { ...NATIVE_SIGNED, inner: second }]);
      s.explorer.on(s.broadcast, refusal, { text: second.txid });
      const { result } = await renderSweep(s);

      await sweep(result, s);
      await act(() => result.current.retry());

      expect(mocks.wollet.buildChipSweepTxAsync).toHaveBeenCalledTimes(2);
      expect(broadcasts(s)).toEqual([first.txHex, second.txHex]);
      expect(result.current.status).toBe('succeeded');
      expect(result.current.txid).toBe(second.txid);
      const labels = await transactionMetadataStorage.getByTxHashes(
        [first.txid, second.txid],
        WALLET_ID,
      );
      expect([...labels.keys()].sort()).toEqual([first.txid, second.txid].sort());
    });

    it.each<[string, unknown, FetchReply, ChipSweepStatus, unknown]>([
      [
        'LWK refuses it and the swept output is spent by now',
        uniffiError('chip sweep: boom'),
        spent,
        'succeeded',
        undefined,
      ],
      [
        'the wallet cannot pay its fee and the swept output is spent by now',
        { tag: 'InsufficientFee' },
        spent,
        'succeeded',
        undefined,
      ],
      [
        'it costs more than the fee shown and the swept output is spent by now',
        nativeSigned({ fee: 48n }),
        spent,
        'succeeded',
        undefined,
      ],
      [
        'LWK refuses it and the swept output is still unspent',
        uniffiError('chip sweep: boom'),
        unspent,
        'failed',
        expect.any(LwkServiceError),
      ],
    ])(
      'settles a retry that does not build by the chip: %s',
      async (_label, retryBuild, reread, status, error) => {
        const s = prepare('liquid', [NATIVE_SIGNED, retryBuild]);
        s.explorer.on(s.broadcast, unavailable);
        s.explorer.on(s.outspend, unspent, reread);
        const { result } = await renderSweep(s);

        await sweep(result, s);
        expect(result.current.status).toBe('failed');

        await act(() => result.current.retry());

        expect(result.current.status).toBe(status);
        expect(result.current.txid).toBeUndefined();
        expect(result.current.error).toEqual(error);
        expect(broadcasts(s)).toHaveLength(1);
        expect(rereads(s)).toHaveLength(2);
      },
    );
  });

  it.each<[string, Partial<UseChipSweepParams>]>([
    ['key', { key: undefined }],
    ['destination', { destination: undefined }],
    ['wallet id', { walletId: undefined }],
  ])('starts nothing without a %s', async (_input, missing) => {
    const s = prepare('bitcoin');
    const { result } = await renderSweep(s, missing);

    await sweep(result, s);

    expect(result.current.status).toBe('idle');
    expect(s.explorer.calls).toEqual([]);
    expect(await labelRows()).toEqual([]);
    expect(logger.getEntries()).toContainEqual(
      expect.objectContaining({ level: 'ERROR', context: 'useChipSweep' }),
    );
  });

  it.each(CHAINS)("keeps the caller's key through a failure (%s)", async chain => {
    const s = prepare(chain);
    s.explorer.on(s.broadcast, refusal);
    const original = Uint8Array.from(s.key.scalar);
    const { result } = await renderSweep(s);

    await sweep(result, s);

    expect(result.current.status).toBe('failed');
    expect(s.key.scalar).toEqual(original);
  });

  it('sweeps even when the label cannot be saved', async () => {
    const s = prepare('bitcoin');
    s.explorer.on(s.broadcast, accepted(s));
    // With the table gone the save fails in SQLite itself; withRealDatabase recreates it next test.
    await databaseService.mutate([TABLES.transactionMetadata], async tx => {
      tx.execute(`DROP TABLE ${TABLES.transactionMetadata}`);
    });
    const { result } = await renderSweep(s);

    await sweep(result, s);

    expect(result.current.status).toBe('succeeded');
    expect(broadcasts(s)).toEqual([s.built.hex]);
  });
});
