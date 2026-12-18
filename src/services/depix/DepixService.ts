import { appService } from '../appService';
import { accountService } from '../account';
import { logger } from '../../utils/logger';
import { toSnake } from '../../utils/caseConvert';
import { AnkaraHttpClient } from '../ankara/AnkaraHttpClient';
import { HttpError } from '../http/HttpClient';
import type {
  EulenDeposit,
  EulenDepositRequest,
  EulenDepositResponse,
  EulenDepositsResponse,
  EulenFeeCalculation,
} from './types';

const LOG_TAG = 'DepixService';

class DepixServiceClass extends AnkaraHttpClient {
  constructor() {
    super(LOG_TAG, { convertToCamel: true });
  }

  private withAuth<T>(fn: (token: string) => Promise<T>): Promise<T> {
    const walletId = appService.getCurrentWallet()?.id;
    if (!walletId) throw new Error('No active wallet');
    return accountService.withAuth(walletId, fn);
  }

  /**
   * Fetch all deposits for the current user.
   * 404 means the Eulen profile doesn't exist yet — treat as empty list.
   */
  async getDeposits(): Promise<EulenDeposit[]> {
    try {
      const data = await this.withAuth(token =>
        this.request<EulenDepositsResponse>('GET', '/api/v1/eulen/deposits/', { token }),
      );
      logger.log(LOG_TAG, `Fetched ${data.deposits.length} deposits`);
      return data.deposits;
    } catch (error) {
      if (error instanceof HttpError && error.status === 404) {
        logger.log(LOG_TAG, 'No Eulen profile yet, returning empty deposits');
        return [];
      }
      throw error;
    }
  }

  /** Submit a new deposit and get back the PIX QR payload. */
  async createDeposit(req: EulenDepositRequest): Promise<EulenDepositResponse> {
    logger.log(LOG_TAG, 'Creating deposit', { amountBrlCents: req.amountBrlCents });
    return this.withAuth(token =>
      this.request<EulenDepositResponse>('POST', '/api/v1/eulen/deposit/', {
        body: toSnake(req),
        token,
      }),
    );
  }

  /** Calculate the PIX↔DePix fee breakdown for a given amount. */
  async calculateFee(
    params: { grossAmountBrlCents: number } | { netAmountBrlCents: number },
  ): Promise<EulenFeeCalculation> {
    const query =
      'grossAmountBrlCents' in params
        ? `gross_amount_brl_cents=${params.grossAmountBrlCents}`
        : `net_amount_brl_cents=${params.netAmountBrlCents}`;
    logger.log(LOG_TAG, `Calculating fee: ${query}`);
    return this.withAuth(token =>
      this.request<EulenFeeCalculation>('GET', `/api/v1/eulen/pix-depix-fee/?${query}`, { token }),
    );
  }
}

export const depixService = new DepixServiceClass();
