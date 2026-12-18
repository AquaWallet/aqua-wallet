import { secureStorage, SecureStorageKeys } from '../storage';
import { appSettingsService } from '../settings';
import { toSupportedLanguage } from '../settings/types';
import { getAnkaraClient } from './AnkaraClient';
import { HttpError } from '../http/HttpClient';
import { isTokenExpiredOrAboutToExpire } from './jwtUtils';
import { logger } from '../../utils/logger';
import { ObservableManager } from '../../utils/observable';
import type { IObservable, Observer } from '../../utils/observable';
import type {
  AuthTokenResponse,
  AccountServiceState,
  ProfileResponse,
  AccountUpdate,
  ProfileChange,
} from './types';
import type { ILnAddressRegistration } from '../lightning-address/types';
import { ANKARA_LANGUAGES, DEFAULT_ACCOUNT_STATE, isAuthenticated } from './types';
import { toStoredProfile } from './profileMapper';
// Type-only import is erased at compile time — no circular dependency at runtime
import type { appService as _appService } from '../appService';

const LOG_TAG = 'AccountService';

/** Lazy import to break circular dependency (appService imports accountService) */
function getAppService(): typeof _appService {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('../appService').appService;
}

/**
 * Per-wallet JAN3/Ankara auth store: state and tokens keyed by walletId.
 *
 * - Token refresh is serialized per wallet (concurrent calls await the in-flight refresh).
 * - A 401 from any authenticated call force-signs-out unless OTP verification is in progress.
 * - Completing sign-in also signs out any other wallet already bound to the same JAN3 user ID.
 */
class AccountService implements IObservable<AccountUpdate> {
  private readonly observable = new ObservableManager<AccountUpdate>(LOG_TAG);

  /** Fired when an authenticated profile is applied (prev captured before persist) */
  private readonly profileObservable = new ObservableManager<ProfileChange>(LOG_TAG);

  private states: Map<string, AccountServiceState> = new Map();

  private refreshPromises: Map<string, Promise<void>> = new Map();

  private lnAddressRegistration: ILnAddressRegistration | null = null;

  // ============================================
  // PUBLIC API
  // ============================================

  getState(walletId: string): AccountServiceState {
    return this.states.get(walletId) || DEFAULT_ACCOUNT_STATE;
  }

  subscribe(observer: Observer<AccountUpdate>): () => void {
    return this.observable.subscribe(observer);
  }

  subscribeProfileChange(observer: Observer<ProfileChange>): () => void {
    return this.profileObservable.subscribe(observer);
  }

  setLnAddressRegistration(handler: ILnAddressRegistration): void {
    this.lnAddressRegistration = handler;
  }

  async activateLnAddress(walletId: string): Promise<void> {
    if (!this.lnAddressRegistration) throw new Error('LnAddressRegistration not set');
    await this.lnAddressRegistration.activate(walletId);
  }

  async initialize(walletId: string): Promise<void> {
    if (!walletId) {
      this.setState(walletId, { ...DEFAULT_ACCOUNT_STATE });
      return;
    }

    logger.log(LOG_TAG, `Initializing auth for wallet: ${walletId}`);

    try {
      const accessToken = await this.getAccessToken(walletId);

      if (accessToken) {
        try {
          const profile = await getAnkaraClient().getUser(accessToken);
          await this.applyAuthenticatedProfile(walletId, profile);
          logger.log(LOG_TAG, `Restored auth from token for wallet: ${walletId}`);
          void this.lnAddressRegistration?.maybeRegister(walletId);
          return;
        } catch (error) {
          logger.warn(LOG_TAG, 'Failed to fetch profile with stored token', error);
          if (error instanceof HttpError && error.status === 401) {
            // Session is dead server-side — sign out instead of falling back to a stale cached profile.
            await this.onUnauthorized(walletId);
            return;
          }
          // Token may be invalid for another reason (network, timeout) — fall through to wallet metadata check
        }
      }

      const wallet = getAppService().getWalletById(walletId);
      if (wallet?.profileResponse) {
        logger.debug(
          LOG_TAG,
          'Found stored profile but no valid token, restoring as authenticated',
        );
        this.setState(walletId, {
          authState: { status: 'authenticated', profile: wallet.profileResponse },
          isLoading: false,
          error: null,
        });
        logger.log(LOG_TAG, `Restored auth from wallet profile for wallet: ${walletId}`);
        void this.lnAddressRegistration?.maybeRegister(walletId);
        return;
      }

      this.setState(walletId, { ...DEFAULT_ACCOUNT_STATE });
      logger.log(LOG_TAG, `No auth data for wallet: ${walletId}`);
    } catch (error) {
      logger.error(LOG_TAG, `Failed to initialize auth for wallet: ${walletId}`, error);
      this.setState(walletId, { ...DEFAULT_ACCOUNT_STATE });
    }
  }

  async sendOtp(walletId: string, email: string): Promise<void> {
    this.setLoading(walletId, true);

    try {
      const { languageCode } = await appSettingsService.getSettings();
      await getAnkaraClient().login({
        email,
        language: toSupportedLanguage(ANKARA_LANGUAGES, languageCode, 'en'),
      });
      logger.log(LOG_TAG, 'OTP sent');

      this.setState(walletId, {
        authState: { status: 'pendingOtpVerification' },
        isLoading: false,
        error: null,
      });
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to send OTP', error);
      this.setState(walletId, {
        authState: { status: 'unauthenticated' },
        isLoading: false,
        error: error instanceof Error ? error : new Error('Failed to send OTP'),
      });
    }
  }

  async verifyOtp(walletId: string, email: string, otp: string): Promise<void> {
    this.setLoading(walletId, true);

    try {
      const tokenResponse = await getAnkaraClient().verify({ email, otp_code: otp });

      await this.completeVerification(walletId, tokenResponse);
      logger.log(LOG_TAG, `Verification successful for wallet: ${walletId}`);
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to verify OTP', error);
      this.setState(walletId, {
        authState: { status: 'pendingOtpVerification' },
        isLoading: false,
        error: error instanceof Error ? error : new Error('Failed to verify OTP'),
      });
    }
  }

  private async completeVerification(
    walletId: string,
    tokenResponse: AuthTokenResponse,
  ): Promise<void> {
    await this.saveToken(walletId, tokenResponse);

    let profile: ProfileResponse;
    try {
      profile = await getAnkaraClient().getUser(tokenResponse.access);
    } catch (error) {
      if (error instanceof HttpError && error.status === 401) {
        await this.onUnauthorized(walletId);
      }
      throw error;
    }

    const isBoundToOtherWallet = profile.fingerprint != null && profile.fingerprint !== walletId;
    if (isBoundToOtherWallet) {
      logger.log(LOG_TAG, `Fingerprint mismatch for wallet: ${walletId}, rebind required`);
      this.setState(walletId, {
        authState: { status: 'pendingWalletRebind' },
        isLoading: false,
        error: null,
      });
      return;
    }

    await this.signOutConflictingWallets(walletId, profile.id);
    await this.applyAuthenticatedProfile(walletId, profile);
    void this.lnAddressRegistration?.maybeRegister(walletId);
  }

  /**
   * Re-fetches the profile after a successful address registration with override.
   * Signs out any conflicting wallets now that fingerprints match.
   */
  async refreshAfterRebind(walletId: string): Promise<void> {
    await this.withAuth(walletId, async token => {
      const profile = await getAnkaraClient().getUser(token);
      logger.info(
        LOG_TAG,
        `refreshAfterRebind profile — toggled=${profile.ln_address_toggled} giftOpened=${profile.ln_address_gift_opened}`,
      );
      await this.signOutConflictingWallets(walletId, profile.id);
      await this.applyAuthenticatedProfile(walletId, profile);
    });
    void this.lnAddressRegistration?.maybeRegister(walletId);
  }

  clearError(walletId: string): void {
    const current = this.getState(walletId);
    if (!current.error) return;
    this.setState(walletId, { ...current, error: null });
  }

  resetAuthState(walletId: string): void {
    this.setState(walletId, { ...DEFAULT_ACCOUNT_STATE });
    logger.log(LOG_TAG, `Auth state reset for wallet: ${walletId}`);
  }

  async signOut(walletId: string): Promise<void> {
    this.setLoading(walletId, true);

    try {
      await this.deleteToken(walletId);
      await getAppService().clearWalletProfile(walletId);
    } catch (error) {
      logger.error(LOG_TAG, 'Error during sign out cleanup', error);
    }

    this.setState(walletId, { ...DEFAULT_ACCOUNT_STATE });
    logger.log(LOG_TAG, `Signed out wallet: ${walletId}`);
  }

  async onUnauthorized(walletId: string): Promise<void> {
    const currentState = this.getState(walletId);
    if (currentState.authState.status === 'pendingOtpVerification') {
      // Don't sign out during OTP verification flow
      return;
    }

    logger.warn(LOG_TAG, `Unauthorized for wallet: ${walletId}, forcing sign out`);
    await this.signOut(walletId);
  }

  // ============================================
  // TOKEN MANAGEMENT
  // ============================================

  private async readToken(walletId: string): Promise<AuthTokenResponse | null> {
    try {
      const json = await secureStorage.get(SecureStorageKeys.jan3AuthToken(walletId));
      if (!json) {
        return null;
      }
      return JSON.parse(json) as AuthTokenResponse;
    } catch (error) {
      logger.error(LOG_TAG, `Failed to read token for wallet: ${walletId}`, error);
      return null;
    }
  }

  private async saveToken(walletId: string, token: AuthTokenResponse): Promise<void> {
    await secureStorage.save(SecureStorageKeys.jan3AuthToken(walletId), JSON.stringify(token));
    logger.debug(LOG_TAG, `Token saved for wallet: ${walletId}`);
  }

  private async deleteToken(walletId: string): Promise<void> {
    await secureStorage.delete(SecureStorageKeys.jan3AuthToken(walletId));
    logger.debug(LOG_TAG, `Token deleted for wallet: ${walletId}`);
  }

  /**
   * Get a valid access token, refreshing if needed.
   * Returns null if no token exists or refresh fails.
   */
  private async getAccessToken(walletId: string): Promise<string | null> {
    const token = await this.readToken(walletId);
    if (!token) {
      return null;
    }

    if (isTokenExpiredOrAboutToExpire(token.access)) {
      logger.debug(
        LOG_TAG,
        `Access token expired or about to expire for wallet: ${walletId}, refreshing...`,
      );
      try {
        await this.refreshAccessToken(walletId);
        const refreshed = await this.readToken(walletId);
        return refreshed?.access || null;
      } catch (error) {
        logger.error(LOG_TAG, `Token refresh failed for wallet: ${walletId}`, error);
        return null;
      }
    }

    return token.access;
  }

  /**
   * Get a valid token and pass it to fn, throwing if unauthenticated.
   * Use this in services that need a Bearer token rather than calling
   * getAccessToken + null-check in every method.
   */
  async withAuth<T>(walletId: string, fn: (token: string) => Promise<T>): Promise<T> {
    const token = await this.getAccessToken(walletId);
    if (!token) throw new Error('Not authenticated');
    try {
      return await fn(token);
    } catch (error) {
      if (error instanceof HttpError && error.status === 401) {
        await this.onUnauthorized(walletId);
      }
      throw error;
    }
  }

  /** Refetch profile from API and sync wallet metadata + auth state. */
  async refreshProfile(walletId: string): Promise<void> {
    await this.withAuth(walletId, async token => {
      const profile = await getAnkaraClient().getUser(token);
      await this.applyAuthenticatedProfile(walletId, profile);
    });
  }

  /**
   * Refresh the access token using the refresh token.
   * Serialized: concurrent calls for the same wallet await the existing refresh.
   */
  private async refreshAccessToken(walletId: string): Promise<void> {
    const existing = this.refreshPromises.get(walletId);
    if (existing) {
      logger.debug(LOG_TAG, `Refresh already in progress for wallet: ${walletId}, waiting...`);
      await existing;
      return;
    }

    const refreshPromise = this.performRefresh(walletId);
    this.refreshPromises.set(walletId, refreshPromise);

    try {
      await refreshPromise;
    } finally {
      this.refreshPromises.delete(walletId);
    }
  }

  private async performRefresh(walletId: string): Promise<void> {
    const oldToken = await this.readToken(walletId);
    if (!oldToken) {
      throw new Error('No token to refresh');
    }

    try {
      const response = await getAnkaraClient().refreshToken({ refresh: oldToken.refresh });

      // Keep the old refresh token, replace access token
      const newToken: AuthTokenResponse = {
        access: response.access,
        refresh: oldToken.refresh,
      };

      await this.saveToken(walletId, newToken);
      logger.log(LOG_TAG, `Token refreshed for wallet: ${walletId}`);
    } catch (error) {
      logger.warn(LOG_TAG, `Token refresh failed for wallet: ${walletId}`, error);
      await this.deleteToken(walletId);
      throw error;
    }
  }

  /**
   * Sign out any other wallet that has the same JAN3 user ID.
   * Prevents duplicate sessions across wallets.
   */
  private async signOutConflictingWallets(currentWalletId: string, userId: string): Promise<void> {
    const conflicting = getAppService().getWalletsByUserId(userId, currentWalletId);

    for (const wallet of conflicting) {
      logger.log(LOG_TAG, `Signing out conflicting wallet: ${wallet.id}`);
      await this.deleteToken(wallet.id);
      await getAppService().clearWalletProfile(wallet.id);
      this.setState(wallet.id, { ...DEFAULT_ACCOUNT_STATE });
    }
  }

  // ============================================
  // STATE MANAGEMENT
  // ============================================

  private getPreviousProfile(walletId: string): ProfileResponse | undefined {
    const wallet = getAppService().getWalletById(walletId);
    if (wallet?.profileResponse) {
      return wallet.profileResponse as ProfileResponse;
    }
    const state = this.getState(walletId);
    if (isAuthenticated(state.authState)) {
      return state.authState.profile;
    }
    return undefined;
  }

  private async applyAuthenticatedProfile(
    walletId: string,
    profile: ProfileResponse,
  ): Promise<void> {
    const prev = this.getPreviousProfile(walletId);
    await getAppService().updateWalletProfile(walletId, toStoredProfile(profile));
    this.setState(walletId, {
      authState: { status: 'authenticated', profile },
      isLoading: false,
      error: null,
    });
    this.profileObservable.notify({ walletId, prev, next: profile });
  }

  private setState(walletId: string, state: AccountServiceState): void {
    this.states.set(walletId, state);
    this.notifyListeners(walletId);
  }

  private setLoading(walletId: string, isLoading: boolean): void {
    const current = this.getState(walletId);
    this.setState(walletId, { ...current, isLoading, error: null });
  }

  private notifyListeners(walletId: string): void {
    this.observable.notify({ walletId, state: this.getState(walletId) });
  }
}

export const accountService = new AccountService();
