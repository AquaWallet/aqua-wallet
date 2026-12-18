/**
 * Per-wallet TBC anonymous account lifecycle. Never logs token values.
 */

import { secureStorage, SecureStorageKeys } from '../../../storage';
import { isTokenExpiredOrAboutToExpire } from '../../../account/jwtUtils';
import { logger } from '../../../../utils/logger';
import { getTbcApiClient, TbcApiClient } from './TbcApiClient';
import { getTbcBaseUrl, TBC_ACCESS_TOKEN_REFRESH_BUFFER_MS, TBC_REFERRAL_CODE } from './config';
import type { TbcTokenPair, TbcTokens } from './types';

const LOG_TAG = 'TbcSession';

/** Tokens only work against the host that issued them, so the host is stored beside them. */
interface StoredTbcTokens extends TbcTokens {
  host: string;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function isStoredTbcTokens(value: unknown): value is StoredTbcTokens {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Partial<StoredTbcTokens>;
  return (
    isNonEmptyString(candidate.accessToken) &&
    isNonEmptyString(candidate.refreshToken) &&
    isNonEmptyString(candidate.recoveryToken) &&
    isNonEmptyString(candidate.host)
  );
}

export class TbcSession {
  private readonly client: TbcApiClient;

  private readonly inFlight = new Map<string, Promise<string>>();

  /** Never pruned: falling back to 0 would make a stale acquisition look current. */
  private readonly generations = new Map<string, number>();

  /** Without it a save and a clearTokens delete can interleave inside secure storage. */
  private readonly writeLocks = new Map<string, Promise<unknown>>();

  constructor(client: TbcApiClient = getTbcApiClient()) {
    this.client = client;
  }

  async withAuth<T>(walletId: string, fn: (accessToken: string) => Promise<T>): Promise<T> {
    const accessToken = await this.getValidAccessToken(walletId);
    return fn(accessToken);
  }

  async getValidAccessToken(walletId: string): Promise<string> {
    if (!walletId) {
      throw new Error('TbcSession: walletId is required');
    }

    const running = this.inFlight.get(walletId);
    if (running) {
      return running;
    }

    // Before the first await: a clear landing during the read must invalidate this.
    const generation = this.generationOf(walletId);
    const tokens = await this.readTokens(walletId);

    if (
      tokens &&
      !isTokenExpiredOrAboutToExpire(tokens.accessToken, TBC_ACCESS_TOKEN_REFRESH_BUFFER_MS)
    ) {
      return tokens.accessToken;
    }

    // Concurrent callers all pass the first check before any of them registers.
    const existing = this.inFlight.get(walletId);
    if (existing) {
      return existing;
    }

    const promise = this.acquireAccessToken(walletId, tokens, generation).finally(() => {
      // A newer acquisition may already own this entry.
      if (this.inFlight.get(walletId) === promise) {
        this.inFlight.delete(walletId);
      }
    });
    // A stale acquisition must not become the shared result for later callers.
    if (this.generationOf(walletId) === generation) {
      this.inFlight.set(walletId, promise);
    }
    return promise;
  }

  async clearTokens(walletId: string): Promise<void> {
    if (!walletId) {
      return;
    }
    // Bumped before any await so a failing delete still invalidates in-flight work.
    this.generations.set(walletId, this.generationOf(walletId) + 1);
    this.inFlight.delete(walletId);
    await this.withWriteLock(walletId, () =>
      secureStorage.delete(SecureStorageKeys.giftCardTbcTokens(walletId)),
    );
    logger.log(LOG_TAG, `Cleared TBC tokens for wallet ${walletId}`);
  }

  /**
   * Refresh, then recover, then sign up. Only a failed request moves down a
   * rung; a storage failure propagates so it can never provision a second account.
   */
  private async acquireAccessToken(
    walletId: string,
    stored: TbcTokens | null,
    generation: number,
  ): Promise<string> {
    if (stored && !isTokenExpiredOrAboutToExpire(stored.refreshToken, 0)) {
      const pair = await this.attempt('Refresh', walletId, () =>
        this.client.refreshToken(stored.refreshToken),
      );
      if (pair) {
        return this.persist(walletId, { ...pair, recoveryToken: stored.recoveryToken }, generation);
      }
    }

    if (stored) {
      const pair = await this.attempt('Recovery', walletId, () =>
        this.client.loginAnon(stored.recoveryToken),
      );
      if (pair) {
        return this.persist(walletId, { ...pair, recoveryToken: stored.recoveryToken }, generation);
      }
    }

    const account = await this.client.signUpAnon(TBC_REFERRAL_CODE);
    logger.log(LOG_TAG, `Created anonymous TBC account for wallet ${walletId}`);
    return this.persist(walletId, account, generation);
  }

  private async attempt(
    step: string,
    walletId: string,
    request: () => Promise<TbcTokenPair>,
  ): Promise<TbcTokenPair | null> {
    try {
      const pair = await request();
      logger.log(LOG_TAG, `${step} succeeded for wallet ${walletId}`);
      return pair;
    } catch (error) {
      logger.warn(
        LOG_TAG,
        `${step} failed for wallet ${walletId}, falling back`,
        error instanceof Error ? error.name : 'unknown error',
      );
      return null;
    }
  }

  /** Saves the tokens unless the wallet was cleared since this acquisition began. */
  private async persist(walletId: string, tokens: TbcTokens, generation: number): Promise<string> {
    await this.withWriteLock(walletId, async () => {
      // Final inside the lock: no delete or newer save can interleave with the write.
      if (this.generationOf(walletId) !== generation) {
        logger.warn(LOG_TAG, `Dropped stale TBC tokens for cleared wallet ${walletId}`);
        return;
      }
      const record: StoredTbcTokens = {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        recoveryToken: tokens.recoveryToken,
        host: getTbcBaseUrl(),
      };
      await secureStorage.save(
        SecureStorageKeys.giftCardTbcTokens(walletId),
        JSON.stringify(record),
      );
      logger.log(LOG_TAG, `Saved TBC tokens for wallet ${walletId}`);
    });
    return tokens.accessToken;
  }

  private withWriteLock<T>(walletId: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.writeLocks.get(walletId) ?? Promise.resolve();
    const next = previous.then(() => fn());
    // Never-rejecting handle so one failed write can't stall the queue.
    this.writeLocks.set(
      walletId,
      next.catch(() => undefined),
    );
    return next;
  }

  private async readTokens(walletId: string): Promise<TbcTokens | null> {
    // Unguarded: a read failure is not "no account", and must not trigger a sign-up.
    const json = await secureStorage.get(SecureStorageKeys.giftCardTbcTokens(walletId));
    if (!json) {
      return null;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch (error) {
      // error.message can echo characters of the blob it failed to parse.
      logger.error(
        LOG_TAG,
        `Discarding corrupt TBC tokens for wallet ${walletId}`,
        error instanceof Error ? error.name : 'unknown error',
      );
      return null;
    }

    if (!isStoredTbcTokens(parsed)) {
      logger.error(
        LOG_TAG,
        `Discarding malformed TBC tokens for wallet ${walletId}`,
        'shape mismatch',
      );
      return null;
    }

    if (parsed.host !== getTbcBaseUrl()) {
      logger.log(LOG_TAG, `Ignoring TBC tokens from another environment for wallet ${walletId}`);
      return null;
    }

    return parsed;
  }

  private generationOf(walletId: string): number {
    return this.generations.get(walletId) ?? 0;
  }
}

export const tbcSession = new TbcSession();
