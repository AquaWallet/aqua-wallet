import { databaseService, TABLES, type TransactionMetadata } from '../../src/services/database';
import { transactionMetadataStorage } from '../../src/services/transactions/TransactionMetadataStorage';
import { TransactionMetadataType, type TransactionMetadataInput } from '../../src/services/transactions/types';
import { fiatRateSnapshotFromRaw } from '../../src/services/transactions/displayUtils';
import { AssetId } from '../../src/services/wallet/types';
import { CurrencyCode } from '../../src/services/utils/types';

const makeInput = (over: Partial<TransactionMetadataInput> = {}): TransactionMetadataInput => ({
  txHash: 'tx-1',
  walletId: 'wA',
  assetId: AssetId.LBTC,
  network: 'liquid',
  txType: TransactionMetadataType.SEND,
  ...over,
});

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

const waitFor = async (cond: () => boolean, timeoutMs = 2000): Promise<void> => {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
    await sleep(10);
  }
};

describe('TransactionMetadataStorage (real SQL via node:sqlite mock)', () => {
  beforeAll(async () => {
    await databaseService.initialize();
  });

  beforeEach(async () => {
    await databaseService.recreateDatabase();
  });

  it('save() round-trips and a partial re-save updates only provided fields (one row, note + created_at preserved)', async () => {
    const confidentialAddress =
      'VJL5gvxF1nTD8XYZJiYk9m6LtKKXiBwvzsL6dvZUTQdA1Ai4kUvcaU45RZJSeSKyeV6Fs9D6zsQ1F14i9';
    const first = await transactionMetadataStorage.save(
      makeInput({ note: 'my note', swapOrderId: 'ord-1', receiveAddress: confidentialAddress }),
    );
    expect(first.txHash).toBe('tx-1');
    expect(first.walletId).toBe('wA');
    expect(first.assetId).toBe(AssetId.LBTC);
    expect(first.network).toBe('liquid');
    expect(first.txType).toBe(TransactionMetadataType.SEND);
    expect(first.note).toBe('my note');
    expect(first.swapOrderId).toBe('ord-1');
    expect(first.receiveAddress).toBe(confidentialAddress);

    await sleep(5); // ensure a distinguishable updated_at
    const second = await transactionMetadataStorage.save(
      makeInput({ txType: TransactionMetadataType.SWAP }), // no note, no swapOrderId, no receiveAddress
    );

    const rows = await databaseService.query(
      `SELECT * FROM ${TABLES.transactionMetadata} WHERE tx_hash = ?`,
      ['tx-1'],
    );
    expect(rows).toHaveLength(1); // ON CONFLICT(tx_hash, wallet_id) — no second row
    expect(second.txType).toBe(TransactionMetadataType.SWAP);
    expect(second.note).toBe('my note'); // omitted fields untouched
    expect(second.swapOrderId).toBe('ord-1');
    expect(second.receiveAddress).toBe(confidentialAddress); // not clobbered by the partial re-save
    expect(second.createdAt.getTime()).toBe(first.createdAt.getTime()); // created_at excluded from SET
    expect(second.updatedAt.getTime()).toBeGreaterThan(first.updatedAt.getTime());
  });

  it('mergeMissing() inserts with its own dates and fills only what a stored record lacks', async () => {
    await transactionMetadataStorage.save(makeInput({ txHash: 'tx-1', note: 'typed in aqua-neo' }));
    await transactionMetadataStorage.save(makeInput({ txHash: 'tx-3', note: '' }));
    await transactionMetadataStorage.save(
      makeInput({ txHash: 'tx-4', currencyAtExecution: 'EUR' }),
    );

    const result = await transactionMetadataStorage.mergeMissing([
      {
        ...makeInput({
          txHash: 'tx-1',
          note: 'from the old app',
          fiatRateAtExecution: '84267.05',
          currencyAtExecution: 'USD',
        }),
        createdAt: 5,
        updatedAt: 5,
      },
      {
        ...makeInput({ txHash: 'tx-2', note: 'old', blindingData: '1,a1,b1,c1' }),
        createdAt: 1_600_000_000_000,
        updatedAt: 1_600_000_000_000,
      },
      { ...makeInput({ txHash: 'tx-3', note: 'emptied in aqua-neo' }), createdAt: 7, updatedAt: 7 },
      {
        ...makeInput({
          txHash: 'tx-4',
          fiatRateAtExecution: '50000',
          currencyAtExecution: 'USD',
        }),
        createdAt: 9,
        updatedAt: 9,
      },
    ]);

    expect(result).toEqual({ inserted: 1, filled: 1, unchanged: 2 });
    expect(await transactionMetadataStorage.getByTxHash('tx-1', 'wA')).toMatchObject({
      note: 'typed in aqua-neo',
      fiatRateAtExecution: '84267.05',
      currencyAtExecution: 'USD',
    });
    const old = await transactionMetadataStorage.getByTxHash('tx-2', 'wA');
    expect(old).toMatchObject({ note: 'old', blindingData: '1,a1,b1,c1' });
    expect(old?.createdAt.getTime()).toBe(1_600_000_000_000);
    expect((await transactionMetadataStorage.getByTxHash('tx-3', 'wA'))?.note).toBe('');
    const currencyOnly = await transactionMetadataStorage.getByTxHash('tx-4', 'wA');
    expect(currencyOnly?.currencyAtExecution).toBe('EUR');
    expect(currencyOnly?.fiatRateAtExecution).toBeUndefined();
  });

  it('keys rows per (txHash, walletId): same tx in two wallets stays two rows', async () => {
    await transactionMetadataStorage.save(makeInput({ walletId: 'wA', note: 'note-A' }));
    await transactionMetadataStorage.save(makeInput({ walletId: 'wB', note: 'note-B' }));

    const rows = await databaseService.query(
      `SELECT * FROM ${TABLES.transactionMetadata} WHERE tx_hash = ?`,
      ['tx-1'],
    );
    expect(rows).toHaveLength(2);

    const forB = await transactionMetadataStorage.getByTxHash('tx-1', 'wB');
    expect(forB?.walletId).toBe('wB');
    expect(forB?.note).toBe('note-B');
  });

  it('getByTxHashes() scoped to a wallet returns only that wallet entries keyed by txHash', async () => {
    await transactionMetadataStorage.save(makeInput({ txHash: 't1', walletId: 'wA' }));
    await transactionMetadataStorage.save(makeInput({ txHash: 't2', walletId: 'wA' }));
    await transactionMetadataStorage.save(makeInput({ txHash: 't3', walletId: 'wB' }));

    const map = await transactionMetadataStorage.getByTxHashes(['t1', 't2', 't3'], 'wA');
    expect(map.size).toBe(2);
    expect(map.get('t1')?.walletId).toBe('wA');
    expect(map.get('t2')?.walletId).toBe('wA');
    expect(map.has('t3')).toBe(false); // wB's row not leaked
  });

  it("a Lightning send's fiat snapshot rebuilds from the lockup hash after a restart", async () => {
    await transactionMetadataStorage.save(
      makeInput({
        txHash: 'lockup-tx',
        txType: TransactionMetadataType.SUBMARINE_SWAP,
        fiatRateAtExecution: '50000',
        currencyAtExecution: CurrencyCode.EUR,
      }),
    );

    const map = await transactionMetadataStorage.getByTxHashes(['lockup-tx'], 'wA');
    const stored = map.get('lockup-tx');
    expect(stored).toBeDefined();
    expect(fiatRateSnapshotFromRaw(stored ?? {})).toEqual({
      rate: 50000,
      currency: CurrencyCode.EUR,
    });
  });

  it('setNote(): refuses without row+context, creates via createContext with default txType, updates existing preserving fields', async () => {
    // (a) no existing row, no createContext → false, nothing created
    expect(await transactionMetadataStorage.setNote('missing-tx', 'wA', 'note')).toBe(false);
    expect(await transactionMetadataStorage.getByTxHash('missing-tx')).toBeNull();

    // (b) no existing row, createContext → true, row created with note + default SEND type
    const created = await transactionMetadataStorage.setNote('created-tx', 'wA', 'created note', {
      assetId: AssetId.BTC,
      network: 'bitcoin',
    });
    expect(created).toBe(true);
    const row = await transactionMetadataStorage.getByTxHash('created-tx', 'wA');
    expect(row?.note).toBe('created note');
    expect(row?.txType).toBe(TransactionMetadataType.SEND);
    expect(row?.assetId).toBe(AssetId.BTC);
    expect(row?.network).toBe('bitcoin');

    // (c) existing row → true, note updated, other fields preserved
    await transactionMetadataStorage.save(
      makeInput({
        txHash: 'existing-tx',
        txType: TransactionMetadataType.SWAP,
        swapOrderId: 'ord-7',
        note: 'old note',
        blindingData: '1,a1,b1,c1',
      }),
    );
    expect(await transactionMetadataStorage.setNote('existing-tx', 'wA', 'new note')).toBe(true);
    const updated = await transactionMetadataStorage.getByTxHash('existing-tx', 'wA');
    expect(updated?.note).toBe('new note');
    expect(updated?.txType).toBe(TransactionMetadataType.SWAP);
    expect(updated?.swapOrderId).toBe('ord-7');
    expect(updated?.blindingData).toBe('1,a1,b1,c1');
  });

  it('observeByTxHash() emits initial state, re-emits on save, and stops after unsubscribe', async () => {
    const emissions: TransactionMetadata[][] = [];
    const sub = transactionMetadataStorage
      .observeByTxHash('obs-tx')
      .subscribe(value => emissions.push(value));

    await waitFor(() => emissions.length === 1);
    expect(emissions[0]).toEqual([]); // initial emission before any row exists

    await transactionMetadataStorage.save(makeInput({ txHash: 'obs-tx', note: 'observed' }));
    await waitFor(() => emissions.length === 2);
    expect(emissions[1]).toHaveLength(1);
    expect(emissions[1][0].txHash).toBe('obs-tx');
    expect(emissions[1][0].note).toBe('observed');

    sub.unsubscribe();
    await transactionMetadataStorage.save(makeInput({ txHash: 'obs-tx', note: 'after unsub' }));
    await sleep(50); // give a (wrong) emission time to land
    expect(emissions).toHaveLength(2); // no emissions after unsubscribe

    expect(() => sub.unsubscribe()).not.toThrow(); // idempotent
  });

  it('updateTxHash() (RBF) moves the row to the new hash preserving the note; missing hash → false', async () => {
    await transactionMetadataStorage.save(makeInput({ txHash: 'txOld', note: 'rbf note' }));

    expect(await transactionMetadataStorage.updateTxHash('txOld', 'txNew', 'wA')).toBe(true);
    const moved = await transactionMetadataStorage.getByTxHash('txNew', 'wA');
    expect(moved?.note).toBe('rbf note');
    expect(moved?.txType).toBe(TransactionMetadataType.SEND);
    expect(await transactionMetadataStorage.getByTxHash('txOld')).toBeNull();

    expect(await transactionMetadataStorage.updateTxHash('nope', 'whatever', 'wA')).toBe(false);
  });
});
