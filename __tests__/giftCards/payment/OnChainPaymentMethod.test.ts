import { OnChainPaymentMethod } from '../../../src/services/giftCards/payment/OnChainPaymentMethod';
import { GiftCardPaymentMethodId } from '../../../src/services/giftCards/payment/types';
import { AssetId } from '../../../src/services/wallet/types';

const target = {
  method: GiftCardPaymentMethodId.ON_CHAIN,
  address: 'bc1qexample',
  amount: 150_000,
};

function setup() {
  const wallet = { sendTransaction: jest.fn() };
  return { wallet, method: new OnChainPaymentMethod([AssetId.BTC], wallet as never) };
}

describe('OnChainPaymentMethod', () => {
  it('sends the order amount to its address at the chosen fee rate', async () => {
    const { wallet, method } = setup();
    wallet.sendTransaction.mockResolvedValue({ txId: 'tx-1', feeAmount: 420, sentAmount: 150_000 });

    const result = await method.pay(target, AssetId.BTC, { feeRate: 7 });

    expect(wallet.sendTransaction).toHaveBeenCalledWith({
      address: 'bc1qexample',
      amount: 150_000,
      assetId: AssetId.BTC,
      feeRate: 7,
    });
    expect(result).toEqual({
      txId: 'tx-1',
      assetId: AssetId.BTC,
      amount: 150_000,
      feeAmount: 420,
      recipient: 'bc1qexample',
    });
  });

  it('refuses to broadcast without a fee rate', async () => {
    const { wallet, method } = setup();

    await expect(method.pay(target, AssetId.BTC, {})).rejects.toThrow('needs a fee rate');
    expect(wallet.sendTransaction).not.toHaveBeenCalled();
  });
});
