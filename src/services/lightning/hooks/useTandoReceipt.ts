import { useCallback, useMemo } from 'react';
import { useLaunchUrl } from '../../../hooks/useLaunchUrl';
import { isHttpsUrl } from '../../../utils/isHttpsUrl';
import { logger } from '../../../utils/logger';

const LOG_TAG = 'useTandoReceipt';
const TANDO_LN_DOMAINS = ['bitcoin.co.ke'];

function isTandoAddress(address: string): boolean {
  const lowered = address.trim().toLowerCase();
  return TANDO_LN_DOMAINS.some(d => lowered.endsWith(`@${d}`));
}

export interface UseTandoReceiptArgs {
  lnurlSource: string | undefined;
  receiptUrl: string | undefined;
}

export interface UseTandoReceiptResult {
  receiptUrl: string | null;
  openReceipt: () => void;
}

export function useTandoReceipt(args: UseTandoReceiptArgs): UseTandoReceiptResult {
  const { lnurlSource, receiptUrl: rawUrl } = args;

  const receiptUrl = useMemo(() => {
    if (!lnurlSource || !isTandoAddress(lnurlSource)) return null;
    if (!rawUrl || !isHttpsUrl(rawUrl)) return null;
    return rawUrl;
  }, [lnurlSource, rawUrl]);

  const launch = useLaunchUrl(receiptUrl);
  const openReceipt = useCallback(() => {
    logger.log(LOG_TAG, 'User tapped View M-Pesa Receipt');
    launch();
  }, [launch]);

  return { receiptUrl, openReceipt };
}
