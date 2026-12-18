/**
 * LnAddressRegistrationService Tests
 *
 * Tests for maybeRegister() guard clauses, happy path, concurrent deduplication,
 * and error-swallowing behavior.
 */

jest.mock('../../src/services/gdk/NativeGdk', () => ({}));

jest.mock('../../src/services/settings/FeatureFlagsService', () => ({
  featureFlagsService: { isLnAddressEnabled: jest.fn() },
}));

jest.mock('../../src/services/account', () => ({
  accountService: {
    getState: jest.fn(),
    withAuth: jest.fn(),
    refreshProfile: jest.fn(),
  },
}));

jest.mock('../../src/services/account/types', () => ({
  isAuthenticated: jest.fn(),
}));

jest.mock('../../src/services/wallet/WalletService', () => ({
  walletService: { getReceiveAddress: jest.fn() },
}));

jest.mock('../../src/services/lightning-address/Jan3LightningAddressesClient', () => ({
  Jan3LightningAddressesClient: jest.fn().mockImplementation(() => ({
    registerAddresses: jest.fn().mockResolvedValue(undefined),
  })),
}));

import { lnAddressRegistrationService } from '../../src/services/lightning-address/LnAddressRegistrationService';
import { accountService } from '../../src/services/account';
import { featureFlagsService } from '../../src/services/settings/FeatureFlagsService';
import { walletService } from '../../src/services/wallet/WalletService';
import { isAuthenticated } from '../../src/services/account/types';
import { Jan3LightningAddressesClient } from '../../src/services/lightning-address/Jan3LightningAddressesClient';

const mockIsAuthenticated = isAuthenticated as unknown as jest.Mock;
const mockIsLnAddressEnabled = featureFlagsService.isLnAddressEnabled as jest.Mock;
const mockGetState = accountService.getState as jest.Mock;
const mockWithAuth = accountService.withAuth as jest.Mock;
const mockRefreshProfile = accountService.refreshProfile as jest.Mock;
const mockGetReceiveAddress = walletService.getReceiveAddress as jest.Mock;
const MockLightningAddressesClient = Jan3LightningAddressesClient as jest.Mock;

const WALLET_ID = 'abc12345';

function makeAuthenticatedState(profileOverrides: Record<string, unknown> = {}) {
  const profile = {
    id: 'user-1',
    email: 'test@jan3.com',
    ln_username: 'satoshi',
    fingerprint: WALLET_ID,
    new_addresses_needed: 2,
    is_superuser: false,
    is_staff: false,
    is_active: true,
    date_joined: '2024-01-01',
    groups: [],
    user_permissions: [],
    ...profileOverrides,
  };
  return {
    authState: { status: 'authenticated', profile },
    isLoading: false,
    error: null,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  (
    lnAddressRegistrationService as unknown as { inFlight: Map<string, Promise<void>> }
  ).inFlight.clear();

  // Defaults: everything enabled and ready for the happy path
  mockIsLnAddressEnabled.mockReturnValue(true);
  mockIsAuthenticated.mockReturnValue(true);
  mockGetState.mockReturnValue(makeAuthenticatedState());
  mockGetReceiveAddress.mockResolvedValue({ address: 'VJLzxxxxxxxxxxxxxxxxxxxxxxx' });
  mockWithAuth.mockImplementation(
    async (_walletId: string, fn: (token: string) => Promise<void>) => {
      await fn('mock-access-token');
    },
  );
  mockRefreshProfile.mockResolvedValue(undefined);
});

// ============================================================================
// Guard clauses
// ============================================================================

describe('LnAddressRegistrationService', () => {
  describe('maybeRegister — guard clauses', () => {
    it('should skip when walletId is empty', async () => {
      await lnAddressRegistrationService.maybeRegister('');

      expect(mockIsLnAddressEnabled).not.toHaveBeenCalled();
      expect(mockGetReceiveAddress).not.toHaveBeenCalled();
    });

    it('should skip when ln_address feature flag is disabled', async () => {
      mockIsLnAddressEnabled.mockReturnValue(false);

      await lnAddressRegistrationService.maybeRegister(WALLET_ID);

      expect(mockGetState).not.toHaveBeenCalled();
      expect(mockGetReceiveAddress).not.toHaveBeenCalled();
    });

    it('should skip when user is not authenticated', async () => {
      mockIsAuthenticated.mockReturnValue(false);
      mockGetState.mockReturnValue({
        authState: { status: 'unauthenticated' },
        isLoading: false,
        error: null,
      });

      await lnAddressRegistrationService.maybeRegister(WALLET_ID);

      expect(mockGetReceiveAddress).not.toHaveBeenCalled();
    });

    it('should skip when ln_username is empty', async () => {
      mockGetState.mockReturnValue(makeAuthenticatedState({ ln_username: '' }));

      await lnAddressRegistrationService.maybeRegister(WALLET_ID);

      expect(mockGetReceiveAddress).not.toHaveBeenCalled();
    });

    it('should skip when ln_username is undefined', async () => {
      mockGetState.mockReturnValue(makeAuthenticatedState({ ln_username: undefined }));

      await lnAddressRegistrationService.maybeRegister(WALLET_ID);

      expect(mockGetReceiveAddress).not.toHaveBeenCalled();
    });

    it('should skip when account fingerprint is bound to a different wallet', async () => {
      mockGetState.mockReturnValue(makeAuthenticatedState({ fingerprint: 'other-wallet-id' }));

      await lnAddressRegistrationService.maybeRegister(WALLET_ID);

      expect(mockGetReceiveAddress).not.toHaveBeenCalled();
    });

    it('should proceed when fingerprint is null (unbound account)', async () => {
      mockGetState.mockReturnValue(
        makeAuthenticatedState({ fingerprint: null, new_addresses_needed: 1 }),
      );

      await lnAddressRegistrationService.maybeRegister(WALLET_ID);

      expect(mockGetReceiveAddress).toHaveBeenCalledTimes(1);
    });

    it('should skip when new_addresses_needed is 0', async () => {
      mockGetState.mockReturnValue(makeAuthenticatedState({ new_addresses_needed: 0 }));

      await lnAddressRegistrationService.maybeRegister(WALLET_ID);

      expect(mockGetReceiveAddress).not.toHaveBeenCalled();
    });

    it('should skip when new_addresses_needed is undefined (defaults to 0)', async () => {
      mockGetState.mockReturnValue(makeAuthenticatedState({ new_addresses_needed: undefined }));

      await lnAddressRegistrationService.maybeRegister(WALLET_ID);

      expect(mockGetReceiveAddress).not.toHaveBeenCalled();
    });
  });

  // ============================================================================
  // Happy path
  // ============================================================================

  describe('maybeRegister — happy path', () => {
    it('should generate the correct number of addresses', async () => {
      mockGetState.mockReturnValue(makeAuthenticatedState({ new_addresses_needed: 3 }));

      await lnAddressRegistrationService.maybeRegister(WALLET_ID);

      expect(mockGetReceiveAddress).toHaveBeenCalledTimes(3);
    });

    it('should call registerAddresses with walletId as fingerprint and generated addresses', async () => {
      const mockRegisterAddresses = jest.fn().mockResolvedValue(undefined);
      MockLightningAddressesClient.mockImplementation(() => ({
        registerAddresses: mockRegisterAddresses,
      }));

      mockGetState.mockReturnValue(makeAuthenticatedState({ new_addresses_needed: 2 }));
      mockGetReceiveAddress
        .mockResolvedValueOnce({ address: 'addr-1' })
        .mockResolvedValueOnce({ address: 'addr-2' });

      await lnAddressRegistrationService.maybeRegister(WALLET_ID);

      expect(mockRegisterAddresses).toHaveBeenCalledWith({
        fingerprint: WALLET_ID,
        addresses: ['addr-1', 'addr-2'],
      });
    });

    it('should refresh the profile after registering addresses', async () => {
      await lnAddressRegistrationService.maybeRegister(WALLET_ID);

      expect(mockRefreshProfile).toHaveBeenCalledWith(WALLET_ID);
    });

    it('should not call refreshProfile when no addresses were generated', async () => {
      mockGetReceiveAddress.mockResolvedValue(null);

      await lnAddressRegistrationService.maybeRegister(WALLET_ID);

      expect(mockRefreshProfile).not.toHaveBeenCalled();
    });
  });

  // ============================================================================
  // Error handling
  // ============================================================================

  describe('maybeRegister — error handling', () => {
    it('should not throw when registerAddresses fails', async () => {
      const mockRegisterAddresses = jest.fn().mockRejectedValue(new Error('Network error'));
      MockLightningAddressesClient.mockImplementation(() => ({
        registerAddresses: mockRegisterAddresses,
      }));

      await expect(lnAddressRegistrationService.maybeRegister(WALLET_ID)).resolves.toBeUndefined();
    });

    it('should not throw when withAuth fails', async () => {
      mockWithAuth.mockRejectedValue(new Error('Token expired'));

      await expect(lnAddressRegistrationService.maybeRegister(WALLET_ID)).resolves.toBeUndefined();
    });

    it('should skip addresses where getReceiveAddress returns no address', async () => {
      const mockRegisterAddresses = jest.fn().mockResolvedValue(undefined);
      MockLightningAddressesClient.mockImplementation(() => ({
        registerAddresses: mockRegisterAddresses,
      }));

      mockGetState.mockReturnValue(makeAuthenticatedState({ new_addresses_needed: 3 }));
      mockGetReceiveAddress
        .mockResolvedValueOnce({ address: 'addr-1' })
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ address: '' });

      await lnAddressRegistrationService.maybeRegister(WALLET_ID);

      expect(mockRegisterAddresses).toHaveBeenCalledWith({
        fingerprint: WALLET_ID,
        addresses: ['addr-1'],
      });
    });
  });

  // ============================================================================
  // Concurrent deduplication
  // ============================================================================

  describe('maybeRegister — concurrent deduplication', () => {
    it('should only perform registration once when called concurrently for the same wallet', async () => {
      // Create the deferred promise upfront so resolveRegistration is assigned
      // before withAuth is called (which happens asynchronously inside the chain).
      let resolveRegistration!: () => void;
      const deferred = new Promise<void>(resolve => {
        resolveRegistration = resolve;
      });
      const slowWithAuth = jest.fn().mockReturnValue(deferred);
      mockWithAuth.mockImplementation(slowWithAuth);

      const first = lnAddressRegistrationService.maybeRegister(WALLET_ID);
      const second = lnAddressRegistrationService.maybeRegister(WALLET_ID);

      // Flush microtasks so both calls reach the inFlight check before resolving.
      await Promise.resolve();

      resolveRegistration();
      await Promise.all([first, second]);

      expect(slowWithAuth).toHaveBeenCalledTimes(1);
    });

    it('should allow a new registration after the first one completes', async () => {
      await lnAddressRegistrationService.maybeRegister(WALLET_ID);
      await lnAddressRegistrationService.maybeRegister(WALLET_ID);

      expect(mockWithAuth).toHaveBeenCalledTimes(2);
    });

    it('should deduplicate per wallet — different wallets register independently', async () => {
      const OTHER_WALLET = 'other999';
      // Return state where fingerprint matches the queried wallet so neither is skipped.
      mockGetState.mockImplementation((walletId: string) =>
        makeAuthenticatedState({ fingerprint: walletId, new_addresses_needed: 1 }),
      );

      await Promise.all([
        lnAddressRegistrationService.maybeRegister(WALLET_ID),
        lnAddressRegistrationService.maybeRegister(OTHER_WALLET),
      ]);

      expect(mockWithAuth).toHaveBeenCalledTimes(2);
    });
  });
});
