import {
  DatabaseExportUnreadableError,
  parseDatabaseExport,
} from '../../src/services/migration/mappers/databaseExport';

const exportJson = (over: Record<string, unknown> = {}): string =>
  JSON.stringify({
    version: 1,
    exportedAt: '2026-09-24T08:49:09.694253Z',
    collections: { transactions: [{ id: 1 }], swapOrders: [], boltzSwaps: [], pegOrders: [] },
    ...over,
  });

describe('parseDatabaseExport', () => {
  it('reads the four collections and the export time, six fraction digits and all', () => {
    const parsed = parseDatabaseExport(exportJson());

    expect(parsed.version).toBe(1);
    expect(parsed.exportedAt).toBe(Date.parse('2026-09-24T08:49:09.694Z'));
    expect(parsed.collections.transactions).toEqual([{ id: 1 }]);
    expect(parsed.collections.pegOrders).toEqual([]);
  });

  it('treats a missing collection as empty and ignores collections it does not know', () => {
    const parsed = parseDatabaseExport(
      exportJson({ collections: { transactions: [], sideshiftOrders: [{ id: 1 }] } }),
    );

    expect(parsed.collections).toEqual({
      transactions: [],
      swapOrders: [],
      boltzSwaps: [],
      pegOrders: [],
    });
  });

  it.each([
    ['a truncated file', exportJson().slice(0, 40), 'notJson'],
    ['a bare list', '[]', 'notAnObject'],
    ['another version', exportJson({ version: 2 }), 'version'],
    ['no export time', exportJson({ exportedAt: undefined }), 'exportedAt'],
    ['no collections', exportJson({ collections: undefined }), 'collections'],
    [
      'a collection that is not a list',
      exportJson({ collections: { swapOrders: {} } }),
      'collection:swapOrders',
    ],
  ])('refuses %s for good', (_label, json, reason) => {
    expect(() => parseDatabaseExport(json)).toThrow(new DatabaseExportUnreadableError(reason));
  });
});
