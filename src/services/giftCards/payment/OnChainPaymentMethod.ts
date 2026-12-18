import type { walletService } from '../../wallet/WalletService';
import type { AssetId } from '../../wallet/types';
import {
  GiftCardPaymentMethodId,
  type GiftCardPaymentMethod,
  type GiftCardPaymentResult,
  type GiftCardPayOptions,
  type OnChainPaymentTarget,
} from './types';

export class OnChainPaymentMethod implements GiftCardPaymentMethod {
  readonly id = GiftCardPaymentMethodId.ON_CHAIN;

  constructor(
    readonly assetIds: AssetId[],
    private readonly wallet: Pick<typeof walletService, 'sendTransaction'>,
  ) {}

  async pay(
    target: OnChainPaymentTarget,
    assetId: AssetId,
    { feeRate }: GiftCardPayOptions,
  ): Promise<GiftCardPaymentResult> {
    if (feeRate == null) {
      throw new Error('On-chain gift card payment needs a fee rate');
    }
    const { txId, feeAmount, sentAmount } = await this.wallet.sendTransaction({
      address: target.address,
      amount: target.amount,
      assetId,
      feeRate,
    });
    return {
      txId,
      assetId,
      amount: sentAmount ?? target.amount,
      feeAmount,
      recipient: target.address,
    };
  }
}
