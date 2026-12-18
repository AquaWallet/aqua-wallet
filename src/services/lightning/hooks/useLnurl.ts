import { useCallback } from 'react';
import { lnurlService } from '../LnurlService';
import type {
  LnurlPayParams,
  LnurlParseResult,
  LnurlPayResult,
  LnurlWithdrawParams,
} from '../lnurl.types';

export const useLnurl = () => {
  const resolveAddress = useCallback(async (input: string): Promise<LnurlParseResult> => {
    return lnurlService.resolveAddress(input);
  }, []);

  /**
   * Call the LNURL-pay callback to get a BOLT11 invoice for the given amount.
   * @returns Callback result — `pr` is the BOLT11 invoice; `successAction`
   *   follows LUD-09 when present.
   */
  const callLnurlPay = useCallback(
    async (params: {
      payParams: LnurlPayParams;
      amountSatoshis: number;
      /** LUD-12 comment, truncated internally to `payParams.commentAllowed`. */
      comment?: string;
    }): Promise<LnurlPayResult> => {
      return lnurlService.callLnurlPay(params);
    },
    [],
  );

  /** LUD-03 redeem — resolves once the service accepts the invoice, not once it pays. */
  const callLnurlWithdraw = useCallback(
    async (params: { withdrawParams: LnurlWithdrawParams; invoice: string }): Promise<void> => {
      return lnurlService.callLnurlWithdraw(params);
    },
    [],
  );

  return {
    resolveAddress,
    callLnurlPay,
    callLnurlWithdraw,
  };
};
