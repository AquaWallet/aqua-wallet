import { useCallback, useEffect, useState } from 'react';
import { useLaunchUrl } from '../../../hooks/useLaunchUrl';
import { logger } from '../../../utils/logger';
import { PROOF_OF_PAYMENT_BASE_URL } from '../../../config/urls';
import { getLnSwapClient } from '../../swap/lightning/LnSwapClient';
import { LnSwapKind } from '../../swap/lightning/LnSwapTypes';
import { useSwapOrder } from '../../swap/hooks/useSwapOrders';
import { SwapOrderStatus } from '../../swap/types';

const LOG_TAG = 'useProofOfPayment';

export interface UseProofOfPaymentResult {
  proofUrl: string | null;
  openProof: () => void;
}

/**
 * Resolves the shareable proof that a Lightning payment settled: the invoice the user paid plus
 * the preimage Boltz released on settling it.
 *
 * the provider serves the preimage only after the swap completes, and the request can fail (service
 * down, pruned swap) — `proofUrl` then stays null and the caller renders no row, rather than a
 * control that leads nowhere.
 */
export function useProofOfPayment(orderId: string | undefined): UseProofOfPaymentResult {
  const { order } = useSwapOrder(orderId);
  const [proofUrl, setProofUrl] = useState<string | null>(null);

  const invoice = order?.invoice;
  const isSettled = order?.status === SwapOrderStatus.COMPLETED;

  useEffect(() => {
    if (!orderId || !invoice || !isSettled) {
      setProofUrl(null);
      return;
    }

    let cancelled = false;
    getLnSwapClient(LnSwapKind.SUBMARINE)
      .getSubmarinePreimage(orderId)
      .then(({ preimage }) => {
        if (cancelled || !preimage) return;
        setProofUrl(
          `${PROOF_OF_PAYMENT_BASE_URL}?invoice=${encodeURIComponent(
            invoice,
          )}&preimage=${encodeURIComponent(preimage)}`,
        );
      })
      .catch(error => {
        if (!cancelled) logger.warn(LOG_TAG, `No preimage for swap ${orderId}`, error);
      });

    return () => {
      cancelled = true;
    };
  }, [orderId, invoice, isSettled]);

  const launch = useLaunchUrl(proofUrl);
  const openProof = useCallback(() => {
    logger.log(LOG_TAG, 'User tapped Proof of Payment');
    launch();
  }, [launch]);

  return { proofUrl, openProof };
}
