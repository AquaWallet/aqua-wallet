/**
 * Verify a market-API PSET before signing (GDK wallet effect).
 *
 * Reuses Instant Swaps' `isSwapPsetDeltaApproved` policy: receive at least the
 * quoted amount; never leave more than send_amount (+ L-BTC network fee); send
 * asset must actually leave the wallet.
 *
 * Full dealer ephemeral-key unblind (agentic-aqua / wally) is a follow-up before
 * flag default-on if we need stronger commitment checks.
 */

import type { NetworkService } from '../../../network/NetworkService';
import type { GdkUtxo } from '../../../gdk/models/GdkConfig';
import { SwapProviderError, SwapProviderErrorCode } from '../../errors';
import { isSwapPsetDeltaApproved } from '../../providers/sideswapVerification';
import { logger } from '../../../../utils/logger';

const LOG_TAG = 'VerifyQuotePset';

function verificationFailed(message: string): never {
  throw new SwapProviderError({
    code: SwapProviderErrorCode.SWAP_VERIFICATION_FAILED,
    message,
  });
}

export async function verifyQuotePset(args: {
  pset: string;
  allUtxos: Record<string, GdkUtxo[]>;
  liquidNetwork: NetworkService;
  sendAssetId: string;
  sendAmount: number;
  recvAssetId: string;
  recvAmount: number;
  receiveEphemeralSk?: string;
  changeEphemeralSk?: string;
}): Promise<void> {
  const { pset, allUtxos, liquidNetwork, sendAssetId, sendAmount, recvAssetId, recvAmount } = args;

  // TODO: use receiveEphemeralSk / changeEphemeralSk to unblind dealer outputs
  // before relying only on GDK getPsbtDetails.

  const details = await liquidNetwork.getPsbtDetails(pset, allUtxos);

  const inputs = details.transaction_inputs ?? [];
  const hasWalletInput = inputs.some(input => input.address_type && input.skip_signing !== true);
  if (!hasWalletInput) {
    verificationFailed(
      'PSET verification failed: no wallet input matched for signing (all skip_signing)',
    );
  }

  if (
    !isSwapPsetDeltaApproved(details, {
      send_asset: sendAssetId,
      recv_asset: recvAssetId,
      send_amount: sendAmount,
      recv_amount: recvAmount,
    })
  ) {
    verificationFailed(
      'PSET verification failed: wallet effect does not match the accepted market quote',
    );
  }
  logger.log(LOG_TAG, 'PSET verified against market quote (GDK details)');
}
