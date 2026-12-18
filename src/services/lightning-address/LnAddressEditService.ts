import { accountService } from '../account';
import { LIQUID_DEFAULT_FEE_RATE } from '../fee/constants';
import { walletService } from '../wallet/WalletService';
import { AssetId, type Asset } from '../wallet/types';
import { logger } from '../../utils/logger';
import { Jan3LightningAddressesClient } from './Jan3LightningAddressesClient';
import type {
  IsLnUsernameAvailableResponse,
  LiquidWalletProduct,
  LnPaymentRequest,
  PaymentAssetTicker,
} from './types';

const LOG_TAG = 'LnAddressEditService';

const PAYMENT_ASSET_TICKERS: Partial<Record<AssetId, PaymentAssetTicker>> = {
  [AssetId.LBTC]: 'L-BTC',
  [AssetId.USDT_LIQUID]: 'USDt',
};

class LnAddressEditService {
  private static instance: LnAddressEditService;

  static getInstance(): LnAddressEditService {
    if (!LnAddressEditService.instance) {
      LnAddressEditService.instance = new LnAddressEditService();
    }
    return LnAddressEditService.instance;
  }

  private withClient<T>(
    walletId: string,
    fn: (client: Jan3LightningAddressesClient) => Promise<T>,
  ): Promise<T> {
    return accountService.withAuth(walletId, async token => {
      const client = new Jan3LightningAddressesClient(async () => token);
      return fn(client);
    });
  }

  async getUsernameUpdateProduct(walletId: string): Promise<LiquidWalletProduct | null> {
    const products = await this.withClient(walletId, client => client.getLnUsernameUpdateProduct());
    return products[0] ?? null;
  }

  async isUsernameAvailable(
    walletId: string,
    username: string,
  ): Promise<IsLnUsernameAvailableResponse> {
    return this.withClient(walletId, client => client.isLnUsernameAvailable(username));
  }

  async createPaymentRequest(
    walletId: string,
    asset: Asset,
    lnUsername: string,
  ): Promise<LnPaymentRequest> {
    const assetTicker = PAYMENT_ASSET_TICKERS[asset.id];
    if (!assetTicker) {
      throw new Error(`Asset ${asset.id} cannot pay for a lightning address change`);
    }

    return this.withClient(walletId, client =>
      client.createLnPaymentRequest({
        asset: assetTicker,
        ln_username: lnUsername,
      }),
    );
  }

  async submitPayment(
    walletId: string,
    paymentRequest: LnPaymentRequest,
    asset: Asset,
  ): Promise<void> {
    const rawTx = await walletService.signLiquidTransaction({
      address: paymentRequest.address,
      amount: paymentRequest.amount,
      assetId: asset.id,
      feeRate: LIQUID_DEFAULT_FEE_RATE,
    });

    await this.withClient(walletId, client =>
      client.submitRawTx({ payment_id: paymentRequest.paymentId, raw_tx: rawTx }),
    );

    await accountService.refreshProfile(walletId);
    logger.info(LOG_TAG, 'Lightning address changed successfully');
  }
}

export const lnAddressEditService = LnAddressEditService.getInstance();
