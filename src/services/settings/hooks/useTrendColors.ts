import { useAquaTheme } from '../../../theme/theme';
import { useApp } from '../../useApp';
import { useWalletSettings } from './useWalletSettings';

const RED_UP_GREEN_DOWN_REGIONS: ReadonlySet<string> = new Set(['CN', 'JP', 'TW']);
const RED_UP_BLUE_DOWN_REGIONS: ReadonlySet<string> = new Set(['KR']);

export interface TrendColors {
  up: string;
  down: string;
}

export function useTrendColors(): TrendColors {
  const { theme } = useAquaTheme();
  const { currentWallet } = useApp();
  const { region } = useWalletSettings(currentWallet?.id ?? '');

  const code = region?.toUpperCase();

  if (code && RED_UP_BLUE_DOWN_REGIONS.has(code)) {
    return { up: theme.colors.accentDanger, down: theme.colors.accentBrand };
  }

  if (code && RED_UP_GREEN_DOWN_REGIONS.has(code)) {
    return { up: theme.colors.accentDanger, down: theme.colors.accentSuccess };
  }

  return { up: theme.colors.accentSuccess, down: theme.colors.accentDanger };
}
