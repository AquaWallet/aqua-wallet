import type { ChipBalance } from '../../src/services/pokerchip/ChipService';
import {
  sweepFeeAsset,
  sweepFeePayer,
  sweepReceived,
  sweepWalletFeeRequirement,
  type ChipSweepFeePayer,
  type SweepWalletFeeRequirement,
} from '../../src/services/pokerchip/chipSweepFeePolicy';
import { AssetId } from '../../src/services/wallet/types';
import { lbtcAsset } from '../utils/mocks.helper';
import { chip, liquidChip } from './chip.helper';

describe('who pays a sweep', () => {
  const CASES: [
    string,
    ChipBalance,
    number,
    ChipSweepFeePayer,
    number,
    AssetId,
    SweepWalletFeeRequirement | undefined,
  ][] = [
    ['a Bitcoin chip', chip(10_000), 220, 'chip', 9_780, AssetId.BTC, undefined],
    [
      'a Liquid chip',
      liquidChip(100_000_000),
      47,
      'wallet',
      100_000_000,
      AssetId.LBTC,
      { required: 44, feeAsset: lbtcAsset },
    ],
  ];

  it.each(CASES)(
    '%s names the payer, what arrives, the fee asset and what the wallet must hold for the fee',
    (_label, swept, feeAmount, payer, received, feeAssetId, walletFee) => {
      expect(sweepFeePayer(swept)).toBe(payer);
      expect(sweepReceived(swept, feeAmount)).toBe(received);
      expect(sweepFeeAsset(swept).id).toBe(feeAssetId);
      expect(sweepWalletFeeRequirement(swept)).toEqual(walletFee);
    },
  );
});
