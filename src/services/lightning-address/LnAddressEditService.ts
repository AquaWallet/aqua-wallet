import { accountService } from '../account';
import type { SendFeeOption } from '../fee/sendFee';
import { sideswapPayjoinService } from '../swap/sideswap/payjoin/SideswapPayjoinService';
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

export interface LnAddressEditDeps {
  withClient: <T>(
    walletId: string,
    fn: (client: Jan3LightningAddressesClient) => Promise<T>,
  ) => Promise<T>;
  signLiquidTransaction: typeof walletService.signLiquidTransaction;
  createTaxiTransaction: typeof sideswapPayjoinService.createTaxiTransaction;
  refreshProfile: (walletId: string) => Promise<unknown>;
}

const DEFAULT_DEPS: LnAddressEditDeps = {
  withClient: (walletId, fn) =>
    accountService.withAuth(walletId, token =>
      fn(new Jan3LightningAddressesClient(async () => token)),
    ),
  signLiquidTransaction: params => walletService.signLiquidTransaction(params),
  createTaxiTransaction: params => sideswapPayjoinService.createTaxiTransaction(params),
  refreshProfile: walletId => accountService.refreshProfile(walletId),
};

export class LnAddressEditService {
  private static instance: LnAddressEditService;
  private readonly deps: LnAddressEditDeps;

  constructor(deps: Partial<LnAddressEditDeps> = {}) {
    this.deps = { ...DEFAULT_DEPS, ...deps };
  }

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
    return this.deps.withClient(walletId, fn);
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

  /** Does not broadcast: JAN3 does. */
  async submitPayment(
    walletId: string,
    paymentRequest: LnPaymentRequest,
    asset: Asset,
    fee: SendFeeOption,
  ): Promise<void> {
    const txHex = await this.signPayment(walletId, paymentRequest, asset, fee);
    await this.submitRawTx(walletId, paymentRequest.paymentId, txHex);
    await this.deps.refreshProfile(walletId);
    logger.info(LOG_TAG, 'Lightning address changed successfully');
  }

  private async signPayment(
    walletId: string,
    paymentRequest: LnPaymentRequest,
    asset: Asset,
    fee: SendFeeOption,
  ): Promise<string> {
    const { address, amountBaseUnits: amount } = paymentRequest;
    if (!Number.isInteger(amount) || amount <= 0) {
      throw new Error(`Invalid payment request amount: ${String(amount)}`);
    }
    if (PAYMENT_ASSET_TICKERS[asset.id] !== paymentRequest.assetTicker) {
      throw new Error(
        `Payment request is for ${String(paymentRequest.assetTicker)}, not ${asset.id}`,
      );
    }

    if (fee.build === 'taxi') {
      const { txHex } = await this.deps.createTaxiTransaction({
        amount,
        address,
        sendAll: false,
        approvedFee: fee.feeAmount,
        walletId,
      });
      return txHex;
    }

    return this.deps.signLiquidTransaction({
      address,
      amount,
      assetId: asset.id,
      feeRate: fee.feeRate,
    });
  }

  private submitRawTx(walletId: string, paymentId: string, rawTx: string): Promise<void> {
    return this.withClient(walletId, client =>
      client.submitRawTx({ payment_id: paymentId, raw_tx: rawTx }),
    );
  }
}

export const lnAddressEditService = LnAddressEditService.getInstance();
