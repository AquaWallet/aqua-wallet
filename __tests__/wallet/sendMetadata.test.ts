import { buildLightningSendMetadata } from '../../src/services/wallet/sendMetadata';
import { TransactionMetadataType } from '../../src/services/transactions/types';
import { CurrencyCode } from '../../src/services/utils/types';

const snapshot = { rate: 50000, currency: CurrencyCode.EUR };

describe('buildLightningSendMetadata', () => {
  it('persists nothing without a lockup hash, or without a snapshot and note', () => {
    expect(buildLightningSendMetadata({ txHash: undefined }, snapshot)).toBeNull();
    expect(buildLightningSendMetadata({ txHash: 'lockup-tx' }, undefined)).toBeNull();
  });

  it('maps a broadcast order to L-BTC submarine-swap metadata carrying the lockup hash and snapshot', () => {
    const metadata = buildLightningSendMetadata({ txHash: 'lockup-tx' }, snapshot);

    expect(metadata?.txHash).toBe('lockup-tx');
    expect(metadata?.asset.isLBTC()).toBe(true);
    expect(metadata?.txType).toBe(TransactionMetadataType.SUBMARINE_SWAP);
    expect(metadata?.snapshot).toEqual(snapshot);
    expect(metadata?.note).toBeUndefined();
  });

  it('carries the user note through to the persisted metadata', () => {
    const metadata = buildLightningSendMetadata({ txHash: 'lockup-tx' }, snapshot, 'thanks!');

    expect(metadata?.note).toBe('thanks!');
  });

  it('still persists a note even when the fiat-rate snapshot is unavailable', () => {
    const metadata = buildLightningSendMetadata({ txHash: 'lockup-tx' }, undefined, 'thanks!');

    expect(metadata).not.toBeNull();
    expect(metadata?.snapshot).toBeUndefined();
    expect(metadata?.note).toBe('thanks!');
  });
});
