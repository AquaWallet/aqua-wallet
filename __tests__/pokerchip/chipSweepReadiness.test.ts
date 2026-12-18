import type { ChipBalance } from '../../src/services/pokerchip/ChipService';
import {
  chipSweepBlocker,
  type ChipSweepBlocker,
  type ChipSweepReadinessInputs,
} from '../../src/services/pokerchip/chipSweepReadiness';
import { BITCOIN_P2PKH, VALID_LIQUID_ADDRESSES, vectorByLabel } from '../kit/vectors/addresses';
import { lbtcAsset } from '../utils/mocks.helper';
import { chip, liquidChip } from './chip.helper';

const FROM_DESCRIPTOR = { openedFromDescriptor: true };
const FROM_MNEMONIC = { openedFromDescriptor: false };

const LEGACY_LIQUID_ADDRESS = vectorByLabel(
  VALID_LIQUID_ADDRESSES,
  'mainnet confidential P2SH-P2WPKH',
).unconfidential;

describe('chipSweepBlocker', () => {
  it.each<[string, ChipBalance, ChipSweepReadinessInputs, ChipSweepBlocker | undefined]>([
    [
      'lets a Bitcoin chip through without reading LWK or the wallet',
      chip(10_000),
      { lwkWallet: null, walletLbtcBalance: 0 },
      undefined,
    ],
    [
      'refuses a Bitcoin chip at a legacy address',
      { ...chip(10_000), address: BITCOIN_P2PKH.value },
      { lwkWallet: null, walletLbtcBalance: 0 },
      { kind: 'unsupportedAddress' },
    ],
    [
      'lets a Liquid chip through when LWK opened from the descriptor and the wallet holds the fee',
      liquidChip(100_000_000),
      { lwkWallet: FROM_DESCRIPTOR, walletLbtcBalance: 44 },
      undefined,
    ],
    [
      'reports Liquid unavailable when LWK is not logged in',
      liquidChip(100_000_000),
      { lwkWallet: null, walletLbtcBalance: 44 },
      { kind: 'liquidUnavailable' },
    ],
    [
      'reports Liquid unavailable when LWK opened from the mnemonic',
      liquidChip(100_000_000),
      { lwkWallet: FROM_MNEMONIC, walletLbtcBalance: 44 },
      { kind: 'liquidUnavailable' },
    ],
    [
      'asks for L-BTC when the wallet holds a sat less than the fee',
      liquidChip(100_000_000),
      { lwkWallet: FROM_DESCRIPTOR, walletLbtcBalance: 43 },
      { kind: 'needsFeeFunds', required: 44, feeAsset: lbtcAsset },
    ],
    [
      'names the address before LWK and the fee',
      { ...liquidChip(100_000_000), address: LEGACY_LIQUID_ADDRESS },
      { lwkWallet: null, walletLbtcBalance: 0 },
      { kind: 'unsupportedAddress' },
    ],
    [
      'names the missing LWK before the missing fee',
      liquidChip(100_000_000),
      { lwkWallet: null, walletLbtcBalance: 0 },
      { kind: 'liquidUnavailable' },
    ],
  ])('%s', (_label, swept, inputs, expected) => {
    expect(chipSweepBlocker(swept, inputs)).toEqual(expected);
  });
});
