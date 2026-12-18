import { useLwk } from '../../lwk/useLwk';
import { useSpendableBalance } from '../../wallet/hooks/useWallet';
import { Asset, AssetId } from '../../wallet/types';
import type { ChipBalance } from '../ChipService';
import { chipSweepBlocker } from '../chipSweepReadiness';
import type { ChipSweepBlocker } from '../chipSweepReadiness';

export function useChipSweepReadiness(chip: ChipBalance | undefined): ChipSweepBlocker | undefined {
  const { walletState } = useLwk();
  const walletLbtcBalance = useSpendableBalance(Asset.fromId(AssetId.LBTC));
  return chip ? chipSweepBlocker(chip, { lwkWallet: walletState, walletLbtcBalance }) : undefined;
}
