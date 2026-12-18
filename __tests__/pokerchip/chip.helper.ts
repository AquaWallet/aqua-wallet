import * as bitcoin from 'bitcoinjs-lib';
import * as ecc from '@bitcoinerlab/secp256k1';

import type { ChipBalance } from '../../src/services/pokerchip/ChipService';
import type { ChipKey } from '../../src/services/pokerchip/chipKey';
import { TransactionPriority } from '../../src/services/fee/types';
import type { FeeRates } from '../../src/services/fee/types';
import { Asset, AssetId } from '../../src/services/wallet/types';
import { LIQUID_CONFIDENTIAL_P2WPKH } from '../kit/vectors/addresses';

export const rates: FeeRates = {
  [TransactionPriority.ECONOMY]: 2,
  [TransactionPriority.STANDARD]: 2,
  [TransactionPriority.PRIORITY]: 5,
  minimum: 1,
};

const chipHolding = (
  kind: Pick<ChipBalance, 'address' | 'chain' | 'asset'>,
  amount: number,
  inputs: number,
): ChipBalance => {
  const share = Math.floor(amount / inputs);
  return {
    ...kind,
    amount,
    explorerUrl: '',
    otherOutputs: 0,
    // The outputs add up to `amount`: the last one carries the rounding remainder.
    utxos: Array.from({ length: inputs }, (_, i) => ({
      txid: 'a'.repeat(64),
      vout: i,
      value: i === inputs - 1 ? amount - share * i : share,
      confirmed: true,
    })),
  };
};

export const chip = (amount: number, inputs = 1): ChipBalance =>
  chipHolding(
    {
      address: 'bc1qjyhtvc6hp8h0k3u7msxpdvlv2xek2hwdjhk5hy',
      chain: 'bitcoin',
      asset: Asset.fromId(AssetId.BTC),
    },
    amount,
    inputs,
  );

export const liquidChip = (amount: number, inputs = 1): ChipBalance =>
  chipHolding(
    {
      address: LIQUID_CONFIDENTIAL_P2WPKH.unconfidential,
      chain: 'liquid',
      asset: Asset.fromId(AssetId.USDT_LIQUID),
    },
    amount,
    inputs,
  );

/** The canonical Casascius mini key, compressed: the vector chipKey is tested on. */
export const canonicalChipKey = (): ChipKey => {
  const scalar = bitcoin.crypto.sha256(Buffer.from('S6c56bnXQiBjk9mqSYE7ykVQ7NzrRy'));
  const publicKey = ecc.pointFromScalar(scalar, true) as Uint8Array;
  return { scalar, publicKey, compressed: true, scriptType: 'p2wpkh' };
};

/** A key for custody tests: it never signs anything, it only shows whether its bytes were zeroed. */
export const dummyChipKey = (fill = 7): ChipKey => ({
  scalar: new Uint8Array(32).fill(fill),
  publicKey: new Uint8Array(33),
  compressed: true,
  scriptType: 'p2wpkh',
});

export const isZeroed = (key: ChipKey): boolean => key.scalar.every(byte => byte === 0);
