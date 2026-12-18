/** TbcSession tests — the per-wallet anonymous-auth token ladder. */

// Any token containing "expired" is treated as expired.
jest.mock('../../../src/services/account/jwtUtils', () => ({
  isTokenExpiredOrAboutToExpire: jest.fn((token: string) => String(token).includes('expired')),
}));

jest.mock('../../../src/services/storage', () => ({
  secureStorage: {
    get: jest.fn(),
    save: jest.fn(),
    delete: jest.fn(),
  },
  SecureStorageKeys: {
    giftCardTbcTokens: (walletId: string) => `giftcard_tbc_tokens_${walletId}`,
  },
}));

import { TbcSession } from '../../../src/services/giftCards/providers/tbc/TbcSession';
import type { TbcApiClient } from '../../../src/services/giftCards/providers/tbc/TbcApiClient';
import { TBC_PROD_API_URL } from '../../../src/services/giftCards/providers/tbc/config';
import { secureStorage } from '../../../src/services/storage';

const getMock = secureStorage.get as jest.Mock;
const saveMock = secureStorage.save as jest.Mock;

interface MockClient {
  signUpAnon: jest.Mock;
  refreshToken: jest.Mock;
  loginAnon: jest.Mock;
}

function makeSession(): { session: TbcSession; client: MockClient } {
  const client: MockClient = {
    signUpAnon: jest.fn(),
    refreshToken: jest.fn(),
    loginAnon: jest.fn(),
  };
  const session = new TbcSession(client as unknown as TbcApiClient);
  return { session, client };
}

interface AnonAccount {
  accessToken: string;
  refreshToken: string;
  recoveryToken: string;
}

/** Blob shape written to secure storage: the three tokens plus the host that issued them. */
const stored = (tokens: AnonAccount, host = TBC_PROD_API_URL) =>
  JSON.stringify({ ...tokens, host });

const tokensFor = (
  over: Partial<Record<'accessToken' | 'refreshToken' | 'recoveryToken', string>>,
  host = TBC_PROD_API_URL,
) =>
  stored(
    {
      accessToken: over.accessToken ?? 'access',
      refreshToken: over.refreshToken ?? 'refresh',
      recoveryToken: over.recoveryToken ?? 'recovery',
    },
    host,
  );

beforeEach(() => {
  jest.clearAllMocks();
  getMock.mockResolvedValue(null);
  saveMock.mockResolvedValue(undefined);
});

describe('TbcSession', () => {
  it('falls back to recovery login when refresh fails', async () => {
    const { session, client } = makeSession();
    getMock.mockResolvedValue(
      tokensFor({
        accessToken: 'access-expired',
        refreshToken: 'refresh-fresh',
        recoveryToken: 'rec',
      }),
    );
    client.refreshToken.mockRejectedValue(new Error('refresh failed'));
    client.loginAnon.mockResolvedValue({
      accessToken: 'access-login',
      refreshToken: 'refresh-login',
    });

    const result = await session.getValidAccessToken('walletA');

    expect(result).toBe('access-login');
    expect(client.refreshToken).toHaveBeenCalledTimes(1);
    expect(client.loginAnon).toHaveBeenCalledWith('rec');
  });

  it('propagates a secure storage read failure instead of re-provisioning', async () => {
    const { session, client } = makeSession();
    getMock.mockRejectedValue(new Error('keychain unavailable'));

    await expect(session.getValidAccessToken('walletA')).rejects.toThrow('keychain unavailable');
    // a failed read is not "no account" — it must not create a second one
    expect(client.signUpAnon).not.toHaveBeenCalled();
    expect(client.refreshToken).not.toHaveBeenCalled();
    expect(client.loginAnon).not.toHaveBeenCalled();
    expect(saveMock).not.toHaveBeenCalled();
  });

  it('scopes tokens per wallet (wallet A tokens are not used for wallet B)', async () => {
    const { session, client } = makeSession();
    getMock.mockImplementation(async (key: string) =>
      key === 'giftcard_tbc_tokens_walletA' ? tokensFor({ accessToken: 'access-fresh-A' }) : null,
    );
    client.signUpAnon.mockResolvedValue({
      accessToken: 'access-B',
      refreshToken: 'refresh-B',
      recoveryToken: 'recovery-B',
    });

    const a = await session.getValidAccessToken('walletA');
    const b = await session.getValidAccessToken('walletB');

    expect(a).toBe('access-fresh-A');
    expect(b).toBe('access-B');
    expect(client.signUpAnon).toHaveBeenCalledTimes(1);
    expect(saveMock).toHaveBeenCalledWith('giftcard_tbc_tokens_walletB', expect.any(String));
  });

  it('propagates a storage write failure instead of dropping to the next rung', async () => {
    const { session, client } = makeSession();
    getMock.mockResolvedValue(
      tokensFor({
        accessToken: 'access-expired',
        refreshToken: 'refresh-fresh',
        recoveryToken: 'rec',
      }),
    );
    // the refresh request itself succeeds — only persisting fails
    client.refreshToken.mockResolvedValue({
      accessToken: 'access-new',
      refreshToken: 'refresh-rotated',
    });
    saveMock.mockRejectedValue(new Error('keychain write failed'));

    await expect(session.getValidAccessToken('walletA')).rejects.toThrow('keychain write failed');

    expect(client.refreshToken).toHaveBeenCalledTimes(1);
    // a storage failure is not a failed refresh — the ladder must stop here
    expect(client.loginAnon).not.toHaveBeenCalled();
    expect(client.signUpAnon).not.toHaveBeenCalled();
  });
});
