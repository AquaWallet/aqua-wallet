/**
 * MoneyBadger decode API client.
 *
 * Unauthenticated endpoint (backend: aqua-ankara moneybadger/views.py — AllowAny,
 * never reads request.user) — no Jan3 token is sent.
 */

import { isAnkaraDevEnvironment } from '../../config/ankaraConfig';
import { toSnake } from '../../utils/caseConvert';
import { AnkaraHttpClient } from '../ankara/AnkaraHttpClient';
import { logger } from '../../utils/logger';
import type { MoneybadgerDecodeRequest, MoneybadgerDecodeResponse } from './types';

const LOG_TAG = 'MoneybadgerClient';

class MoneybadgerClientClass extends AnkaraHttpClient {
  constructor() {
    super(LOG_TAG, { convertToCamel: true });
  }

  /** POST /api/v1/moneybadger/decode/ — decodes a MoneyBadger QR string into a Lightning address. */
  async decodeMoneybadger(qrData: string): Promise<MoneybadgerDecodeResponse> {
    const isTestnet = isAnkaraDevEnvironment();
    logger.log(LOG_TAG, `Calling POST /api/v1/moneybadger/decode/ (isTestnet=${isTestnet})`);
    const req: MoneybadgerDecodeRequest = { qrData, isTestnet };
    try {
      const response = await this.request<MoneybadgerDecodeResponse>(
        'POST',
        '/api/v1/moneybadger/decode/',
        { body: toSnake(req) },
      );
      logger.log(LOG_TAG, `Decode succeeded: ${response.lightningAddress}`);
      return response;
    } catch (error) {
      logger.warn(LOG_TAG, 'Decode request failed', error);
      throw error;
    }
  }
}

export const moneybadgerClient = new MoneybadgerClientClass();
