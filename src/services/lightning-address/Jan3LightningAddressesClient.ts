import { AnkaraHttpClient } from '../ankara/AnkaraHttpClient';
import type {
  RegisterAddressesRequest,
  IsLnUsernameAvailableResponse,
  LiquidWalletProduct,
  CreatePaymentRequestBody,
  LnPaymentRequest,
  SubmitRawTxRequest,
} from './types';
import { LN_USERNAME_UPDATE_PRODUCT_TYPE } from './types';

const LOG_TAG = 'Jan3LightningAddressesClient';

export class Jan3LightningAddressesClient extends AnkaraHttpClient {
  constructor(getToken: () => Promise<string>) {
    super(LOG_TAG, { getToken, convertToCamel: true });
  }

  async registerAddresses(
    req: RegisterAddressesRequest,
    overrideFingerprint: boolean = false,
  ): Promise<void> {
    await this.authedRequest<void>(
      'POST',
      `/api/v1/auth/user/addresses/?override_fingerprint=${overrideFingerprint}`,
      req,
    );
  }

  async isLnUsernameAvailable(username: string): Promise<IsLnUsernameAvailableResponse> {
    return this.authedRequest<IsLnUsernameAvailableResponse>(
      'GET',
      `/api/v1/auth/user/ln-username/${encodeURIComponent(username)}/is-available`,
    );
  }

  async getLnUsernameUpdateProduct(): Promise<LiquidWalletProduct[]> {
    return this.authedRequest<LiquidWalletProduct[]>(
      'GET',
      `/api/v1/liquid-wallet/products/?product_type=${LN_USERNAME_UPDATE_PRODUCT_TYPE}`,
    );
  }

  async createLnPaymentRequest(body: CreatePaymentRequestBody): Promise<LnPaymentRequest> {
    return this.authedRequest<LnPaymentRequest>(
      'POST',
      '/api/v1/liquid-wallet/payment-request/ln-username/',
      body,
    );
  }

  async submitRawTx(body: SubmitRawTxRequest): Promise<void> {
    await this.authedRequest<void>('POST', '/api/v1/liquid-wallet/payment/submit-raw-tx/', body);
  }
}
