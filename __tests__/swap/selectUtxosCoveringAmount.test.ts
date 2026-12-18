import { selectUtxosCoveringAmount } from '../../src/services/swap/sideswap/selectUtxosCoveringAmount';
import type { GdkUtxo } from '../../src/services/gdk/models/GdkConfig';

const utxo = (satoshi: number): GdkUtxo => ({
  txhash: 'ab'.repeat(32),
  pt_idx: 0,
  subaccount: 0,
  satoshi,
});

describe('selectUtxosCoveringAmount', () => {
  it('picks largest first and stops once the target is covered', () => {
    const selected = selectUtxosCoveringAmount([utxo(100), utxo(500), utxo(200)], 550);
    expect(selected?.map(u => u.satoshi)).toEqual([500, 200]);
  });

  it('returns null when the pool cannot cover the target', () => {
    expect(selectUtxosCoveringAmount([utxo(100), utxo(50)], 200)).toBeNull();
  });

  it('returns an empty selection when target is already covered (0)', () => {
    expect(selectUtxosCoveringAmount([utxo(100)], 0)).toEqual([]);
  });
});
