import { parseBip329Labels, exportBip329Labels } from '../../src/services/transactions/bip329';

describe('parseBip329Labels', () => {
  it('returns empty result for empty content', () => {
    expect(parseBip329Labels('')).toEqual({ labels: [], skippedCount: 0 });
  });

  it('parses a single valid tx label', () => {
    const content = '{"type":"tx","ref":"abc123","label":"Coffee"}';
    expect(parseBip329Labels(content)).toEqual({
      labels: [{ type: 'tx', ref: 'abc123', label: 'Coffee' }],
      skippedCount: 0,
    });
  });

  it('skips malformed JSON lines but keeps valid ones, counting skips', () => {
    const content = [
      '{"type":"tx","ref":"abc123","label":"Coffee"}',
      'not json at all',
      '{"type":"tx","ref":"def456","label":"Rent"}',
    ].join('\n');
    const result = parseBip329Labels(content);
    expect(result.skippedCount).toBe(1);
    expect(result.labels).toEqual([
      { type: 'tx', ref: 'abc123', label: 'Coffee' },
      { type: 'tx', ref: 'def456', label: 'Rent' },
    ]);
  });

  it('skips valid JSON missing required fields, counting them', () => {
    const content = '{"label":"no ref or type"}';
    expect(parseBip329Labels(content)).toEqual({ labels: [], skippedCount: 1 });
  });

  it('filters out non-tx types without counting them as skipped', () => {
    const content = [
      '{"type":"address","ref":"bc1q...","label":"My address"}',
      '{"type":"pubkey","ref":"03abc","label":"My key"}',
    ].join('\n');
    expect(parseBip329Labels(content)).toEqual({ labels: [], skippedCount: 0 });
  });

  it('filters out tx labels with an empty or missing label, without counting them as skipped', () => {
    const content = [
      '{"type":"tx","ref":"abc123","label":""}',
      '{"type":"tx","ref":"def456"}',
    ].join('\n');
    expect(parseBip329Labels(content)).toEqual({ labels: [], skippedCount: 0 });
  });

  it('ignores blank lines', () => {
    const content = '{"type":"tx","ref":"abc123","label":"Coffee"}\n\n';
    expect(parseBip329Labels(content).labels).toHaveLength(1);
  });
});

describe('exportBip329Labels', () => {
  it('returns empty string for no entries', () => {
    expect(exportBip329Labels([])).toBe('');
  });

  it('serializes entries as newline-delimited JSON with no trailing newline', () => {
    const result = exportBip329Labels([
      { txHash: 'abc123', note: 'Coffee' },
      { txHash: 'def456', note: 'Rent' },
    ]);
    expect(result).toBe(
      '{"type":"tx","ref":"abc123","label":"Coffee"}\n{"type":"tx","ref":"def456","label":"Rent"}',
    );
  });

  it('round-trips through parseBip329Labels', () => {
    const entries = [
      { txHash: 'abc123', note: 'Coffee' },
      { txHash: 'def456', note: 'Rent' },
    ];
    const exported = exportBip329Labels(entries);
    const { labels, skippedCount } = parseBip329Labels(exported);
    expect(skippedCount).toBe(0);
    expect(labels).toEqual([
      { type: 'tx', ref: 'abc123', label: 'Coffee' },
      { type: 'tx', ref: 'def456', label: 'Rent' },
    ]);
  });
});
