import * as liquid from 'liquidjs-lib';
import { findLnSwapLockupSpend } from '../../src/services/swap/lightning/lnSwapLockupSpend';

const LOCKUP_SCRIPT = `5120${'ab'.repeat(32)}`;
const LOCKUP_ADDRESS = liquid.address.fromOutputScript(
  Buffer.from(LOCKUP_SCRIPT, 'hex'),
  liquid.networks.liquid,
);
const PREIMAGE = 'cd'.repeat(32);
const HASHLOCK = liquid.crypto.hash160(Buffer.from(PREIMAGE, 'hex')).toString('hex');
const SIG = 'ee'.repeat(64);
const LEAF = 'aa'.repeat(40);
const CONTROL_BLOCK = `c4${'bb'.repeat(32)}`;

const funding = (txid = 'lockup-tx') => ({
  txid,
  vin: [],
  vout: [{ scriptpubkey: LOCKUP_SCRIPT }, { scriptpubkey: '0014change' }],
});
const spend = (txid: string, witness: string[]) => ({
  txid,
  vin: [{ witness, prevout: { scriptpubkey: LOCKUP_SCRIPT } }],
  vout: [{ scriptpubkey: '0014wallet' }],
});

const fetchMock = jest.fn();
const originalFetch = global.fetch;

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
});

afterAll(() => {
  global.fetch = originalFetch;
});

const esploraReturns = (txs: unknown[]): void => {
  fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => txs });
};

const find = () => findLnSwapLockupSpend(LOCKUP_ADDRESS, HASHLOCK, 'Liquid');

describe('findLnSwapLockupSpend', () => {
  it('queries Esplora by the plain SHA-256 of the lockup script', async () => {
    esploraReturns([]);
    await find();

    const scriptHash = liquid.crypto.sha256(Buffer.from(LOCKUP_SCRIPT, 'hex')).toString('hex');
    expect(fetchMock.mock.calls[0][0]).toBe(
      `https://blockstream.info/liquid/api/scripthash/${scriptHash}/txs`,
    );
  });

  it('uses the Liquid testnet explorer for a testnet swap', async () => {
    esploraReturns([]);
    const address = liquid.address.fromOutputScript(
      Buffer.from(LOCKUP_SCRIPT, 'hex'),
      liquid.networks.testnet,
    );
    await findLnSwapLockupSpend(address, HASHLOCK, 'LiquidTestnet');

    expect(fetchMock.mock.calls[0][0]).toContain('/liquidtestnet/api/scripthash/');
  });

  it('reports an unfunded lockup as unspent', async () => {
    esploraReturns([]);
    await expect(find()).resolves.toEqual({ kind: 'unspent' });
  });

  it('reports a funded lockup as unspent', async () => {
    esploraReturns([funding()]);
    await expect(find()).resolves.toEqual({ kind: 'unspent' });
  });

  it('reads a key-path spend as the cooperative claim', async () => {
    esploraReturns([spend('claim-tx', [SIG]), funding()]);
    await expect(find()).resolves.toEqual({ kind: 'claimed', txid: 'claim-tx' });
  });

  it('reads a script-path spend that reveals the preimage as the claim', async () => {
    esploraReturns([spend('claim-tx', [SIG, PREIMAGE, LEAF, CONTROL_BLOCK]), funding()]);
    await expect(find()).resolves.toEqual({ kind: 'claimed', txid: 'claim-tx' });
  });

  it('reads a key-path spend with an annex as the claim', async () => {
    esploraReturns([spend('claim-tx', [SIG, '50aa']), funding()]);
    await expect(find()).resolves.toEqual({ kind: 'claimed', txid: 'claim-tx' });
  });

  it('reads a script-path spend without the preimage as the provider refund', async () => {
    esploraReturns([spend('refund-tx', [SIG, LEAF, CONTROL_BLOCK]), funding()]);
    await expect(find()).resolves.toEqual({ kind: 'refunded', txid: 'refund-tx' });
  });

  it('does not take another 32-byte witness item for the preimage', async () => {
    esploraReturns([spend('refund-tx', [SIG, 'ef'.repeat(32), LEAF, CONTROL_BLOCK]), funding()]);
    await expect(find()).resolves.toEqual({ kind: 'refunded', txid: 'refund-tx' });
  });

  it('keeps a lockup funded twice unspent while one output is left', async () => {
    esploraReturns([spend('claim-tx', [SIG]), funding('lockup-a'), funding('lockup-b')]);
    await expect(find()).resolves.toEqual({ kind: 'unspent' });
  });

  it('accepts the confidential lockup address the swap script stores', async () => {
    esploraReturns([spend('claim-tx', [SIG]), funding()]);
    const confidential = liquid.address.toConfidential(
      LOCKUP_ADDRESS,
      Buffer.from(`02${'11'.repeat(32)}`, 'hex'),
    );

    await expect(findLnSwapLockupSpend(confidential, HASHLOCK, 'Liquid')).resolves.toEqual({
      kind: 'claimed',
      txid: 'claim-tx',
    });
  });

  it('throws when Esplora answers with an error', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 503, json: async () => ({}) });
    await expect(find()).rejects.toThrow('HTTP 503');
  });

  it('throws when Esplora answers with something other than a list', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ error: 'x' }) });
    await expect(find()).rejects.toThrow('unexpected response');
  });

  it('gives up on an explorer that hangs after five seconds', async () => {
    jest.useFakeTimers();
    fetchMock.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    try {
      const pending = expect(find()).rejects.toThrow('aborted');
      jest.advanceTimersByTime(4_999);
      expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(false);
      jest.advanceTimersByTime(1);
      await pending;
    } finally {
      jest.useRealTimers();
    }
  });
});
