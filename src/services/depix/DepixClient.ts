import { logger } from '../../utils/logger';
import { toSnake } from '../../utils/caseConvert';
import { AnkaraHttpClient } from '../ankara/AnkaraHttpClient';
import { EulenApiError, isEulenError, toEulenError } from './eulenError';
import type {
  EulenDeposit,
  EulenDepositRequest,
  EulenDepositResponse,
  EulenDepositStatusResponse,
  EulenDepositsResponse,
  EulenFeeCalculation,
  EulenKycConfirmResponse,
  EulenKycSessionRequest,
  EulenKycSessionResponse,
  EulenUserInfo,
} from './types';

const LOG_TAG = 'DepixService';

export type DepixAuthorizer = <T>(run: (token: string) => Promise<T>) => Promise<T>;

export class DepixService extends AnkaraHttpClient {
  constructor(private readonly authorize: DepixAuthorizer) {
    super(LOG_TAG, { convertToCamel: true });
  }

  private authed<T>(run: (token: string) => Promise<T>): Promise<T> {
    return this.authorize(async token => {
      try {
        return await run(token);
      } catch (error) {
        throw toEulenError(error);
      }
    });
  }

  /**
   * Daily limits, and the signal that this JAN3 account already has an Eulen profile.
   * A 404 profile error means verification has not finished. A 502 is not that.
   */
  async getUserInfo(): Promise<EulenUserInfo> {
    const info = await this.authed(token =>
      this.request<EulenUserInfo>('GET', '/api/v1/eulen/user-info/', { token }),
    );
    if (!Number.isFinite(info.dailyVolumeInCents) || !Number.isFinite(info.maxDailyInCents)) {
      throw new EulenApiError({
        status: 502,
        errorCode: 'EULEN_USER_INFO_API_ERROR',
        message: 'User info limits were not numbers',
      });
    }
    return info;
  }

  async createKycSession(req: EulenKycSessionRequest): Promise<EulenKycSessionResponse> {
    logger.log(LOG_TAG, 'Creating KYC session', { amountBrlCents: req.amountBrlCents });
    const response = await this.authed(token =>
      this.request<EulenKycSessionResponse>('POST', '/api/v1/eulen/kyc/session/', {
        body: toSnake(req),
        token,
      }),
    );
    if (!response.verificationUrl) {
      throw new EulenApiError({
        status: 502,
        errorCode: 'EULEN_KYC_MINT_API_ERROR',
        message: 'Verification session did not include a URL',
      });
    }
    return response;
  }

  async confirmKyc(sessionId: string): Promise<EulenKycConfirmResponse> {
    return this.authed(token =>
      this.request<EulenKycConfirmResponse>('POST', '/api/v1/eulen/kyc/confirm/', {
        body: toSnake({ sessionId }),
        token,
      }),
    );
  }

  /**
   * Every deposit Ankara has for this user, newest first.
   * A missing profile is an empty list. Any other failure, including a 404 Ankara does not
   * explain, is thrown.
   */
  async getDeposits(): Promise<EulenDeposit[]> {
    try {
      const data = await this.authed(token =>
        this.request<EulenDepositsResponse>('GET', '/api/v1/eulen/deposits/', { token }),
      );
      logger.log(LOG_TAG, `Fetched ${data.deposits.length} deposits`);
      return data.deposits;
    } catch (error) {
      if (isEulenError(error, 'EULEN_PROFILE_NOT_FOUND') && error.status === 404) {
        logger.log(LOG_TAG, 'No Eulen profile yet, returning empty deposits');
        return [];
      }
      throw error;
    }
  }

  async getDeposit(depositId: number): Promise<EulenDeposit | null> {
    const data = await this.authed(token =>
      this.request<EulenDepositsResponse>('GET', '/api/v1/eulen/deposits/', {
        token,
        query: { deposit_id: String(depositId) },
      }),
    );
    return data.deposits.find(deposit => deposit.depositId === depositId) ?? null;
  }

  async getDepositStatus(depositId: number): Promise<EulenDepositStatusResponse> {
    return this.authed(token =>
      this.request<EulenDepositStatusResponse>(
        'GET',
        `/api/v1/eulen/deposit/${depositId}/status/`,
        { token },
      ),
    );
  }

  /** `amountBrlCents` is the gross PIX from the quote, not the net the user receives. */
  async createDeposit(req: EulenDepositRequest): Promise<EulenDepositResponse> {
    logger.log(LOG_TAG, 'Creating deposit', { amountBrlCents: req.amountBrlCents });
    return this.authed(token =>
      this.request<EulenDepositResponse>('POST', '/api/v1/eulen/deposit/', {
        body: toSnake(req),
        token,
      }),
    );
  }

  async calculateFee(
    params: { grossAmountBrlCents: number } | { netAmountBrlCents: number },
  ): Promise<EulenFeeCalculation> {
    const query =
      'grossAmountBrlCents' in params
        ? { gross_amount_brl_cents: String(params.grossAmountBrlCents) }
        : { net_amount_brl_cents: String(params.netAmountBrlCents) };
    return this.authed(token =>
      this.request<EulenFeeCalculation>('GET', '/api/v1/eulen/pix-depix-fee/', { token, query }),
    );
  }
}
