/**
 * AccountService Tests
 *
 * Covers the behaviors with the highest correctness risk:
 * - verifyOtp: fingerprint mismatch in profile → pendingWalletRebind state
 * - completeVerification: signs out conflicting wallets on the same JAN3 userId
 * - onUnauthorized: skips sign-out during OTP verification flow
 * - refreshAccessToken: concurrent calls serialized to a single network request
 */

jest.mock('../../src/services/gdk/NativeGdk', () => ({}));

jest.mock('../../src/services/storage', () => ({
  secureStorage: {
    get: jest.fn(),
    save: jest.fn(),
    delete: jest.fn(),
  },
  SecureStorageKeys: jest.requireActual('../../src/services/storage').SecureStorageKeys,
}));

jest.mock('../../src/services/account/AnkaraClient', () => ({
  getAnkaraClient: jest.fn(),
}));

jest.mock('../../src/services/settings', () => ({
  appSettingsService: { getSettings: jest.fn() },
}));

jest.mock('../../src/services/account/jwtUtils', () => ({
  isTokenExpiredOrAboutToExpire: jest.fn(),
}));

jest.mock('../../src/services/appService', () => ({
  appService: {
    updateWalletProfile: jest.fn(),
    clearWalletProfile: jest.fn(),
    getWalletById: jest.fn(),
    getWalletsByUserId: jest.fn(),
    getWallets: jest.fn(),
  },
}));

import { accountService } from '../../src/services/account/AccountService';
import { getAnkaraClient } from '../../src/services/account/AnkaraClient';
import { isTokenExpiredOrAboutToExpire } from '../../src/services/account/jwtUtils';
import { secureStorage, SecureStorageKeys } from '../../src/services/storage';
import { appService } from '../../src/services/appService';
import { appSettingsService } from '../../src/services/settings';
import {
  ANKARA_LANGUAGES,
  DEFAULT_ACCOUNT_STATE,
  type AccountServiceState,
} from '../../src/services/account/types';
import { Languages } from '../../src/services/settings/types';
import { HttpError, HttpTimeoutError } from '../../src/services/http/HttpClient';

const mockGetAnkaraClient = getAnkaraClient as jest.Mock;
const mockIsTokenExpired = isTokenExpiredOrAboutToExpire as jest.Mock;
const mockSecureGet = secureStorage.get as jest.Mock;
const mockSecureSave = secureStorage.save as jest.Mock;
const mockSecureDelete = secureStorage.delete as jest.Mock;
const mockUpdateWalletProfile = appService.updateWalletProfile as jest.Mock;
const mockClearWalletProfile = appService.clearWalletProfile as jest.Mock;
const mockGetWalletsByUserId = appService.getWalletsByUserId as jest.Mock;
const mockGetWalletById = appService.getWalletById as jest.Mock;
const mockGetWallets = appService.getWallets as jest.Mock;
const mockGetSettings = appSettingsService.getSettings as jest.Mock;

const WALLET_ID = 'abc12345';
const EMAIL = 'test@jan3.com';
const OTP = '123456';

function makeProfile(overrides: Record<string, unknown> = {}) {
  return {
    id: 'user-1',
    email: EMAIL,
    ln_username: 'satoshi',
    fingerprint: WALLET_ID,
    new_addresses_needed: 0,
    is_superuser: false,
    is_staff: false,
    is_active: true,
    date_joined: '2024-01-01T00:00:00Z',
    groups: [],
    user_permissions: [],
    ...overrides,
  };
}

function makeTokenResponse(overrides: Record<string, unknown> = {}) {
  return { access: 'access-token', refresh: 'refresh-token', ...overrides };
}

/** Cast to access private maps for test setup/teardown */
type ServicePrivates = {
  states: Map<string, AccountServiceState>;
  refreshPromises: Map<string, Promise<void>>;
};

function privateOf(service: typeof accountService): ServicePrivates {
  return service as unknown as ServicePrivates;
}

function setStateDirectly(walletId: string, state: AccountServiceState) {
  privateOf(accountService).states.set(walletId, state);
}

let mockAnkaraClient: {
  login: jest.Mock;
  verify: jest.Mock;
  getUser: jest.Mock;
  refreshToken: jest.Mock;
};

beforeEach(() => {
  jest.clearAllMocks();
  privateOf(accountService).states.clear();
  privateOf(accountService).refreshPromises.clear();

  mockAnkaraClient = {
    login: jest.fn(),
    verify: jest.fn().mockResolvedValue(makeTokenResponse()),
    getUser: jest.fn().mockResolvedValue(makeProfile()),
    refreshToken: jest.fn(),
  };
  mockGetAnkaraClient.mockReturnValue(mockAnkaraClient);

  mockIsTokenExpired.mockReturnValue(false);
  mockSecureGet.mockResolvedValue(null);
  mockSecureSave.mockResolvedValue(undefined);
  mockSecureDelete.mockResolvedValue(undefined);
  mockUpdateWalletProfile.mockResolvedValue(undefined);
  mockClearWalletProfile.mockResolvedValue(undefined);
  mockGetWalletsByUserId.mockReturnValue([]);
  mockGetWalletById.mockReturnValue(null);
  mockGetWallets.mockReturnValue([]);
  mockGetSettings.mockResolvedValue({ languageCode: 'en' });
});

// ============================================================================
// verifyOtp — fingerprint mismatch
// ============================================================================

describe('AccountService', () => {
  describe('sendOtp language', () => {
    it('sends the current app language to the API', async () => {
      mockGetSettings.mockResolvedValue({ languageCode: 'es' });

      await accountService.sendOtp(WALLET_ID, EMAIL);

      expect(mockAnkaraClient.login).toHaveBeenCalledWith({ email: EMAIL, language: 'es' });
    });

    // Forwarding languageCode unmapped would leave 'fr' here and Ankara would silently
    // fall back to English copy.
    it('maps an unsupported app language before sending', async () => {
      mockGetSettings.mockResolvedValue({ languageCode: 'fr' });

      await accountService.sendOtp(WALLET_ID, EMAIL);

      expect(mockAnkaraClient.login).toHaveBeenCalledWith({ email: EMAIL, language: 'en' });
    });

    it('re-reads the language, so a resend after a language change uses the new one', async () => {
      mockGetSettings.mockResolvedValue({ languageCode: 'en' });
      await accountService.sendOtp(WALLET_ID, EMAIL);

      mockGetSettings.mockResolvedValue({ languageCode: 'es' });
      await accountService.sendOtp(WALLET_ID, EMAIL);

      expect(mockAnkaraClient.login.mock.calls.map(([req]) => req.language)).toEqual(['en', 'es']);
    });

    it('sends a value the API accepts for every app language', async () => {
      for (const { code } of Languages) {
        mockGetSettings.mockResolvedValue({ languageCode: code });
        await accountService.sendOtp(WALLET_ID, EMAIL);
      }

      const sent = mockAnkaraClient.login.mock.calls.map(([req]) => req.language);
      expect(sent).toHaveLength(Languages.length);
      for (const language of sent) {
        expect(ANKARA_LANGUAGES).toContain(language);
      }
    });
  });

  describe('clearError', () => {
    it('drops a failed sendOtp error and keeps the rest of the state', async () => {
      mockAnkaraClient.login.mockRejectedValue(
        new HttpTimeoutError('Request timeout: POST /api/v1/auth/login/'),
      );
      await accountService.sendOtp(WALLET_ID, EMAIL);
      expect(accountService.getState(WALLET_ID).error).toBeInstanceOf(HttpTimeoutError);

      accountService.clearError(WALLET_ID);

      expect(accountService.getState(WALLET_ID)).toEqual({
        authState: { status: 'unauthenticated' },
        isLoading: false,
        error: null,
      });
    });

    it('does not notify subscribers when there is no error to clear', () => {
      const listener = jest.fn();
      const unsubscribe = accountService.subscribe(listener);

      accountService.clearError(WALLET_ID);

      expect(listener).not.toHaveBeenCalled();
      unsubscribe();
    });
  });

  describe('verifyOtp', () => {
    it('should transition to authenticated on successful verification', async () => {
      await accountService.verifyOtp(WALLET_ID, EMAIL, OTP);

      expect(accountService.getState(WALLET_ID).authState.status).toBe('authenticated');
    });

    it('should stay on pendingOtpVerification with error on network failure', async () => {
      mockAnkaraClient.verify.mockRejectedValue(new Error('Network error'));

      await accountService.verifyOtp(WALLET_ID, EMAIL, OTP);

      const state = accountService.getState(WALLET_ID);
      expect(state.authState.status).toBe('pendingOtpVerification');
      expect(state.error).not.toBeNull();
      expect(state.isLoading).toBe(false);
    });

    describe('fingerprint mismatch', () => {
      beforeEach(() => {
        mockAnkaraClient.getUser.mockResolvedValue(makeProfile({ fingerprint: 'other-wallet' }));
        mockGetWalletsByUserId.mockReturnValue([{ id: 'other-wallet' }]);
      });

      it('should transition to pendingWalletRebind', async () => {
        await accountService.verifyOtp(WALLET_ID, EMAIL, OTP);

        expect(accountService.getState(WALLET_ID).authState.status).toBe('pendingWalletRebind');
      });

      it('should NOT sign out conflicting wallets until rebind is confirmed', async () => {
        await accountService.verifyOtp(WALLET_ID, EMAIL, OTP);

        expect(mockSecureDelete).not.toHaveBeenCalled();
        expect(mockClearWalletProfile).not.toHaveBeenCalled();
      });
    });
  });

  describe('refreshAfterRebind', () => {
    it('should sign out conflicting wallets and set authenticated after rebind', async () => {
      const OTHER_WALLET = 'other-wallet';
      const storedToken = makeTokenResponse();
      mockSecureGet.mockResolvedValue(JSON.stringify(storedToken));
      mockIsTokenExpired.mockReturnValue(false);
      mockGetWalletsByUserId.mockReturnValue([{ id: OTHER_WALLET }]);

      await accountService.refreshAfterRebind(WALLET_ID);

      expect(mockSecureDelete).toHaveBeenCalledWith(SecureStorageKeys.jan3AuthToken(OTHER_WALLET));
      expect(mockClearWalletProfile).toHaveBeenCalledWith(OTHER_WALLET);
      expect(accountService.getState(WALLET_ID).authState.status).toBe('authenticated');
    });
  });

  // ============================================================================
  // completeVerification — conflicting wallet sign-out
  // ============================================================================

  describe('completeVerification (via verifyOtp)', () => {
    it('should sign out wallets that share the same JAN3 userId', async () => {
      const OTHER_WALLET = 'other999';
      setStateDirectly(OTHER_WALLET, {
        ...DEFAULT_ACCOUNT_STATE,
        authState: { status: 'authenticated', profile: makeProfile() },
      });
      mockGetWalletsByUserId.mockReturnValue([{ id: OTHER_WALLET }]);

      await accountService.verifyOtp(WALLET_ID, EMAIL, OTP);

      expect(mockSecureDelete).toHaveBeenCalledWith(SecureStorageKeys.jan3AuthToken(OTHER_WALLET));
      expect(mockClearWalletProfile).toHaveBeenCalledWith(OTHER_WALLET);
      expect(accountService.getState(OTHER_WALLET).authState.status).toBe('unauthenticated');
    });

    it('should not affect other wallets with a different userId', async () => {
      mockGetWalletsByUserId.mockReturnValue([]);

      await accountService.verifyOtp(WALLET_ID, EMAIL, OTP);

      expect(mockSecureDelete).not.toHaveBeenCalled();
    });

    it('should store the profile in wallet metadata after verification', async () => {
      const profile = makeProfile({ ln_username: 'nakamoto' });
      mockAnkaraClient.getUser.mockResolvedValue(profile);

      await accountService.verifyOtp(WALLET_ID, EMAIL, OTP);

      expect(mockUpdateWalletProfile).toHaveBeenCalledWith(
        WALLET_ID,
        expect.objectContaining({ ln_username: 'nakamoto' }),
      );
    });

    it('should save the auth token to secure storage', async () => {
      const token = makeTokenResponse({ access: 'my-access', refresh: 'my-refresh' });
      mockAnkaraClient.verify.mockResolvedValue(token);

      await accountService.verifyOtp(WALLET_ID, EMAIL, OTP);

      expect(mockSecureSave).toHaveBeenCalledWith(
        SecureStorageKeys.jan3AuthToken(WALLET_ID),
        JSON.stringify(token),
      );
    });
  });

  // ============================================================================
  // onUnauthorized
  // ============================================================================

  describe('onUnauthorized', () => {
    it('should NOT sign out when status is pendingOtpVerification', async () => {
      setStateDirectly(WALLET_ID, {
        ...DEFAULT_ACCOUNT_STATE,
        authState: { status: 'pendingOtpVerification' },
      });

      await accountService.onUnauthorized(WALLET_ID);

      expect(accountService.getState(WALLET_ID).authState.status).toBe('pendingOtpVerification');
      expect(mockSecureDelete).not.toHaveBeenCalled();
    });

    it('should sign out and reset state when authenticated', async () => {
      setStateDirectly(WALLET_ID, {
        ...DEFAULT_ACCOUNT_STATE,
        authState: { status: 'authenticated', profile: makeProfile() },
      });

      await accountService.onUnauthorized(WALLET_ID);

      expect(accountService.getState(WALLET_ID).authState.status).toBe('unauthenticated');
      expect(mockSecureDelete).toHaveBeenCalledWith(SecureStorageKeys.jan3AuthToken(WALLET_ID));
    });

    it('should sign out when status is unauthenticated (no-op sign out is safe)', async () => {
      // Default state is unauthenticated — just verifies no crash
      await expect(accountService.onUnauthorized(WALLET_ID)).resolves.toBeUndefined();
    });
  });

  // ============================================================================
  // withAuth — 401 wiring
  // ============================================================================

  describe('withAuth', () => {
    it('should call onUnauthorized and rethrow when fn rejects with a 401', async () => {
      const storedToken = makeTokenResponse();
      mockSecureGet.mockResolvedValue(JSON.stringify(storedToken));
      mockIsTokenExpired.mockReturnValue(false);
      setStateDirectly(WALLET_ID, {
        ...DEFAULT_ACCOUNT_STATE,
        authState: { status: 'authenticated', profile: makeProfile() },
      });

      const unauthorizedError = new HttpError(401, 'Unauthorized');

      await expect(
        accountService.withAuth(WALLET_ID, async () => {
          throw unauthorizedError;
        }),
      ).rejects.toBe(unauthorizedError);

      expect(accountService.getState(WALLET_ID).authState.status).toBe('unauthenticated');
      expect(mockSecureDelete).toHaveBeenCalledWith(SecureStorageKeys.jan3AuthToken(WALLET_ID));
    });

    it('should NOT call onUnauthorized for non-401 errors', async () => {
      const storedToken = makeTokenResponse();
      mockSecureGet.mockResolvedValue(JSON.stringify(storedToken));
      mockIsTokenExpired.mockReturnValue(false);
      setStateDirectly(WALLET_ID, {
        ...DEFAULT_ACCOUNT_STATE,
        authState: { status: 'authenticated', profile: makeProfile() },
      });

      await expect(
        accountService.withAuth(WALLET_ID, async () => {
          throw new HttpError(500, 'Server error');
        }),
      ).rejects.toThrow('Server error');

      expect(accountService.getState(WALLET_ID).authState.status).toBe('authenticated');
      expect(mockSecureDelete).not.toHaveBeenCalled();
    });
  });

  // ============================================================================
  // initialize — 401 bypasses the cached-profile fallback
  // ============================================================================

  describe('initialize', () => {
    beforeEach(() => {
      const storedToken = makeTokenResponse();
      mockSecureGet.mockResolvedValue(JSON.stringify(storedToken));
      mockIsTokenExpired.mockReturnValue(false);
      mockGetWalletById.mockReturnValue({ profileResponse: makeProfile() });
    });

    it('should sign out and skip the cached-profile fallback on a 401', async () => {
      mockAnkaraClient.getUser.mockRejectedValue(new HttpError(401, 'Unauthorized'));

      await accountService.initialize(WALLET_ID);

      expect(accountService.getState(WALLET_ID).authState.status).toBe('unauthenticated');
      expect(mockSecureDelete).toHaveBeenCalledWith(SecureStorageKeys.jan3AuthToken(WALLET_ID));
    });

    it('should fall back to the cached wallet profile on a non-401 error', async () => {
      mockAnkaraClient.getUser.mockRejectedValue(new Error('Network error'));

      await accountService.initialize(WALLET_ID);

      const state = accountService.getState(WALLET_ID);
      expect(state.authState.status).toBe('authenticated');
      expect(mockSecureDelete).not.toHaveBeenCalled();
    });

    it('should treat a stored profile without a token as signed out', async () => {
      mockSecureGet.mockResolvedValue(null);

      await accountService.initialize(WALLET_ID);

      expect(accountService.getState(WALLET_ID).authState.status).toBe('unauthenticated');
      expect(mockAnkaraClient.getUser).not.toHaveBeenCalled();
    });
  });

  // ============================================================================
  // Token refresh serialization
  // ============================================================================

  describe('refreshAccessToken serialization', () => {
    it('should make only one network request when called concurrently for the same wallet', async () => {
      const storedToken = makeTokenResponse({ access: 'expired-token' });
      mockSecureGet.mockResolvedValue(JSON.stringify(storedToken));
      mockIsTokenExpired.mockReturnValue(true);

      let resolveRefresh!: () => void;
      const deferred = new Promise<void>(resolve => {
        resolveRefresh = resolve;
      });
      mockAnkaraClient.refreshToken.mockReturnValue(
        deferred.then(() => ({ access: 'new-access-token' })),
      );
      // After refresh, re-read returns new token
      mockSecureSave.mockResolvedValue(undefined);

      const privateService = accountService as unknown as {
        getAccessToken: (walletId: string) => Promise<string | null>;
      };

      const first = privateService.getAccessToken(WALLET_ID);
      const second = privateService.getAccessToken(WALLET_ID);

      await Promise.resolve();
      resolveRefresh();
      await Promise.all([first, second]);

      expect(mockAnkaraClient.refreshToken).toHaveBeenCalledTimes(1);
    });

    it('should allow a fresh refresh after the previous one completes', async () => {
      const storedToken = makeTokenResponse({ access: 'expired-token' });
      mockSecureGet.mockResolvedValue(JSON.stringify(storedToken));
      mockIsTokenExpired.mockReturnValue(true);
      mockAnkaraClient.refreshToken.mockResolvedValue({ access: 'new-token' });

      const privateService = accountService as unknown as {
        getAccessToken: (walletId: string) => Promise<string | null>;
      };

      await privateService.getAccessToken(WALLET_ID);
      await privateService.getAccessToken(WALLET_ID);

      expect(mockAnkaraClient.refreshToken).toHaveBeenCalledTimes(2);
    });
  });

  describe('token refresh failure', () => {
    beforeEach(() => {
      mockSecureGet.mockResolvedValue(JSON.stringify(makeTokenResponse()));
      mockIsTokenExpired.mockReturnValue(true);
      mockGetWalletById.mockReturnValue({ profileResponse: makeProfile() });
    });

    it.each([
      ['a timeout', new HttpTimeoutError('Request timeout: POST /api/v1/auth/refresh/')],
      ['a server error', new HttpError(502, 'Bad Gateway')],
      ['no connection', new TypeError('Network request failed')],
    ])('should keep the token and the session after %s', async (_label, error) => {
      mockAnkaraClient.refreshToken.mockRejectedValue(error);

      await accountService.initialize(WALLET_ID);
      await expect(accountService.withAuth(WALLET_ID, jest.fn())).rejects.toBe(error);

      expect(accountService.getState(WALLET_ID).authState.status).toBe('authenticated');
      expect(mockSecureDelete).not.toHaveBeenCalled();
    });

    it('should sign out when Ankara rejects the refresh token', async () => {
      const rejected = new HttpError(401, 'Token is invalid or expired');
      mockAnkaraClient.refreshToken.mockRejectedValue(rejected);
      setStateDirectly(WALLET_ID, {
        ...DEFAULT_ACCOUNT_STATE,
        authState: { status: 'authenticated', profile: makeProfile() },
      });
      const call = jest.fn();

      await expect(accountService.withAuth(WALLET_ID, call)).rejects.toBe(rejected);

      expect(call).not.toHaveBeenCalled();
      expect(accountService.getState(WALLET_ID).authState.status).toBe('unauthenticated');
      expect(mockSecureDelete).toHaveBeenCalledWith(SecureStorageKeys.jan3AuthToken(WALLET_ID));
      expect(mockClearWalletProfile).toHaveBeenCalledWith(WALLET_ID);
    });
  });
});
