import { useCallback } from 'react';
import Clipboard from '@react-native-clipboard/clipboard';
import { useTranslation } from '../../services';
import { useAquaToast } from './AquaToastProvider';

/** Copies `text` and confirms it with a "{label} copied" toast. */
export function useCopyToClipboard(): (text: string, label: string) => void {
  const { showToast } = useAquaToast();
  const { t } = useTranslation();

  return useCallback(
    (text: string, label: string) => {
      Clipboard.setString(text);
      showToast(t('swapOrderDetailCopied', { label }));
    },
    [showToast, t],
  );
}
