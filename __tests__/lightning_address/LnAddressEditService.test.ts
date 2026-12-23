jest.mock('../../src/services/gdk/NativeGdk', () => ({}));
// The account barrel loads the whole app at import; its edges are injected instead.
jest.mock('../../src/services/account', () => ({ accountService: {} }));

import * as liquid from 'liquidjs-lib';
import { LnAddressEditService } from '../../src/services/lightning-address/LnAddressEditService';
import type { Jan3LightningAddressesClient } from '../../src/services/lightning-address/Jan3LightningAddressesClient';
import type { LnPaymentRequest } from '../../src/services/lightning-address/types';
import type { SendFeeOption } from '../../src/services/fee/sendFee';
import { Asset, AssetId } from '../../src/services/wallet/types';

const WALLET_ID = 'abc12345';

const PAYMENT_REQUEST: LnPaymentRequest = {
  paymentId: 'payment-1',
  status: 'pending',
  productType: 'LN_USERNAME_UPDATE',
  assetTicker: 'L-BTC',
  amountFormatted: '0.00003000',
  amount: '0.00003000',
  amountBaseUnits: 3000,
  address: 'lq1qqjan3paymentaddress',
  expiresAt: '2026-12-02T13:17:38Z',
};

const USDT_PAYMENT_REQUEST: LnPaymentRequest = { ...PAYMENT_REQUEST, assetTicker: 'USDt' };

const LBTC_FEE: SendFeeOption = {
  choice: { kind: 'lbtc' },
  feeAssetId: AssetId.LBTC,
  feeAmount: 26,
  isEnabled: true,
  build: 'gdk',
  feeRate: 0.1,
  speed: null,
};

const TAXI_FEE: SendFeeOption = {
  choice: { kind: 'taxi' },
  feeAssetId: AssetId.USDT_LIQUID,
  feeAmount: 60_000,
  isEnabled: true,
  build: 'taxi',
  feeRate: null,
  speed: null,
};

function makeTx(seed: string) {
  const tx = new liquid.Transaction();
  tx.addInput(Buffer.from(seed.repeat(32), 'hex'), 0);
  return { txId: tx.getId(), txHex: tx.toHex() };
}

const TAXI_TX = makeTx('01');
const GDK_TX = makeTx('02');

function makeService() {
  const submitRawTx = jest.fn().mockResolvedValue(undefined);
  const signLiquidTransaction = jest.fn().mockResolvedValue(GDK_TX.txHex);
  const createTaxiTransaction = jest.fn().mockResolvedValue({
    txHex: TAXI_TX.txHex,
    networkFee: 30,
    assetFee: 60_000,
    blindingData: 'blinding',
  });
  const refreshProfile = jest.fn().mockResolvedValue(undefined);
  const client = { submitRawTx } as unknown as Jan3LightningAddressesClient;
  const service = new LnAddressEditService({
    withClient: (_walletId, fn) => fn(client),
    signLiquidTransaction,
    createTaxiTransaction,
    refreshProfile,
  });
  const pay = (
    assetId: AssetId,
    fee: SendFeeOption,
    request = assetId === AssetId.USDT_LIQUID ? USDT_PAYMENT_REQUEST : PAYMENT_REQUEST,
  ) => service.submitPayment(WALLET_ID, request, Asset.fromId(assetId), fee);
  return {
    pay,
    submitRawTx,
    signLiquidTransaction,
    createTaxiTransaction,
    refreshProfile,
  };
}

describe('LnAddressEditService.submitPayment', () => {
  it('signs the base-unit amount at the selected L-BTC rate, submits it and refreshes the profile', async () => {
    const { pay, submitRawTx, signLiquidTransaction, createTaxiTransaction, refreshProfile } =
      makeService();

    await pay(AssetId.LBTC, LBTC_FEE);

    expect(signLiquidTransaction).toHaveBeenCalledWith({
      address: PAYMENT_REQUEST.address,
      amount: 3000,
      assetId: AssetId.LBTC,
      feeRate: 0.1,
    });
    expect(createTaxiTransaction).not.toHaveBeenCalled();
    expect(submitRawTx).toHaveBeenCalledWith({ payment_id: 'payment-1', raw_tx: GDK_TX.txHex });
    expect(refreshProfile).toHaveBeenCalledWith(WALLET_ID);
  });

  it('builds a Taxi transaction approved at the quoted fee and submits it', async () => {
    const { pay, submitRawTx, signLiquidTransaction, createTaxiTransaction } = makeService();

    await pay(AssetId.USDT_LIQUID, TAXI_FEE);

    expect(createTaxiTransaction).toHaveBeenCalledWith({
      amount: 3000,
      address: PAYMENT_REQUEST.address,
      sendAll: false,
      approvedFee: 60_000,
      walletId: WALLET_ID,
    });
    expect(signLiquidTransaction).not.toHaveBeenCalled();
    expect(submitRawTx).toHaveBeenCalledWith({ payment_id: 'payment-1', raw_tx: TAXI_TX.txHex });
  });

  it.each([undefined, 0, -3000, 0.5])(
    'refuses to sign a payment request whose base-unit amount is %p',
    async amountBaseUnits => {
      const { pay, signLiquidTransaction, createTaxiTransaction, submitRawTx } = makeService();
      const withAmount = (request: LnPaymentRequest) =>
        ({ ...request, amountBaseUnits } as LnPaymentRequest);

      await expect(pay(AssetId.LBTC, LBTC_FEE, withAmount(PAYMENT_REQUEST))).rejects.toThrow(
        'Invalid payment request amount',
      );
      await expect(
        pay(AssetId.USDT_LIQUID, TAXI_FEE, withAmount(USDT_PAYMENT_REQUEST)),
      ).rejects.toThrow('Invalid payment request amount');

      expect(signLiquidTransaction).not.toHaveBeenCalled();
      expect(createTaxiTransaction).not.toHaveBeenCalled();
      expect(submitRawTx).not.toHaveBeenCalled();
    },
  );

  it('refuses to sign a payment request issued for another asset', async () => {
    const { pay, signLiquidTransaction, createTaxiTransaction, submitRawTx } = makeService();

    await expect(pay(AssetId.USDT_LIQUID, TAXI_FEE, PAYMENT_REQUEST)).rejects.toThrow(
      'Payment request is for L-BTC',
    );

    expect(signLiquidTransaction).not.toHaveBeenCalled();
    expect(createTaxiTransaction).not.toHaveBeenCalled();
    expect(submitRawTx).not.toHaveBeenCalled();
  });
});
