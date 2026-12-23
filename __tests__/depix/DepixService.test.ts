import { getAnkaraBaseUrl } from '../../src/config/urls';
import { DepixService } from '../../src/services/depix/DepixClient';
import { EulenApiError } from '../../src/services/depix/eulenError';
import { HttpError } from '../../src/services/http/HttpClient';
import { logger } from '../../src/utils/logger';
import { installFetchStub } from '../kit/fakes/fetchStub';
import { expectNoSecretsLogged } from '../kit/helpers';
import { LIQUID_CONFIDENTIAL_P2WPKH } from '../kit/vectors/addresses';

const authorize = async <T>(run: (token: string) => Promise<T>): Promise<T> => run('token');

const service = () => new DepixService(authorize);

describe('DepixService', () => {
  beforeEach(() => logger.clearHistory());

  it('creates a deposit with the gross amount and the Liquid address', async () => {
    const stub = installFetchStub().on('/api/v1/eulen/deposit/', {
      json: { qr_copy_paste: '00020126', qr_image_url: '', deposit_id: 42 },
    });

    const response = await service().createDeposit({
      amountBrlCents: 10099,
      liquidDepixAddress: LIQUID_CONFIDENTIAL_P2WPKH.value,
    });

    expect(response).toEqual({ qrCopyPaste: '00020126', qrImageUrl: '', depositId: 42 });
    expect(stub.calls).toHaveLength(1);
    expect(stub.calls[0].method).toBe('POST');
    expect(stub.calls[0].url).toBe(`${getAnkaraBaseUrl()}/api/v1/eulen/deposit/`);
    expect(stub.calls[0].headers.authorization).toBe('Bearer token');
    expect(JSON.parse(stub.calls[0].body ?? '')).toEqual({
      amount_brl_cents: 10099,
      liquid_depix_address: LIQUID_CONFIDENTIAL_P2WPKH.value,
    });
  });

  it('opens a pix KYC session without logging the verification URL', async () => {
    const verificationUrl = 'https://verify.example/session?token=secret-session';
    installFetchStub().on('/api/v1/eulen/kyc/session/', {
      json: {
        session_id: 'sess-1',
        status: 'created',
        verification_url: verificationUrl,
        verification_methods: ['pix'],
      },
    });

    const response = await service().createKycSession({
      verificationMethods: ['pix'],
      amountBrlCents: 600,
      destinationWallet: LIQUID_CONFIDENTIAL_P2WPKH.value,
    });

    expect(response.verificationUrl).toBe(verificationUrl);
    expect(response.sessionId).toBe('sess-1');
    expectNoSecretsLogged([verificationUrl]);
  });

  it('confirms a session, reads live status, and loads one deposit by id', async () => {
    const stub = installFetchStub()
      .on('/api/v1/eulen/kyc/confirm/', {
        json: {
          session_id: 'sess-1',
          session_status: 'approved',
          verification_status: 'VERIFIED',
          euid: 'euid-1',
        },
      })
      .on('/api/v1/eulen/deposit/42/status/', {
        json: { deposit_id: 42, status: 'depix_sent' },
      })
      .on('/api/v1/eulen/deposits/', {
        json: {
          count: 1,
          deposits: [
            {
              deposit_id: 42,
              eulen_deposit_id: 'e-1',
              status: 'depix_sent',
              amount_brl_cents: 10099,
              depix_address: LIQUID_CONFIDENTIAL_P2WPKH.value,
              qr_copy_paste: '00020126',
              qr_image_url: '',
              blockchain_tx_id: 'tx-1',
              created: '2026-11-19T14:00:00Z',
              modified: '2026-11-19T14:05:00Z',
            },
          ],
        },
      });

    expect((await service().confirmKyc('sess-1')).sessionStatus).toBe('approved');
    expect(JSON.parse(stub.calls[0].body ?? '')).toEqual({ session_id: 'sess-1' });

    expect(await service().getDepositStatus(42)).toEqual({ depositId: 42, status: 'depix_sent' });
    expect(stub.calls[1].url).toBe(`${getAnkaraBaseUrl()}/api/v1/eulen/deposit/42/status/`);

    const deposit = await service().getDeposit(42);
    expect(deposit?.blockchainTxId).toBe('tx-1');
    expect(stub.calls[2].url).toContain('deposit_id=42');
  });

  it('quotes from the net amount', async () => {
    const stub = installFetchStub().on('/api/v1/eulen/pix-depix-fee/', {
      json: {
        net_amount_brl_cents: 10000,
        extra_charges_brl_cents: 358,
        gross_amount_brl_cents: 10358,
      },
    });

    await expect(service().calculateFee({ netAmountBrlCents: 10000 })).resolves.toEqual({
      netAmountBrlCents: 10000,
      extraChargesBrlCents: 358,
      grossAmountBrlCents: 10358,
    });
    expect(stub.calls[0].url).toContain('net_amount_brl_cents=10000');
  });

  it('turns a missing profile into an empty list and keeps other failures', async () => {
    installFetchStub().on('/api/v1/eulen/deposits/', {
      status: 404,
      json: { error_code: 'EULEN_PROFILE_NOT_FOUND', message: 'missing' },
    });
    await expect(service().getDeposits()).resolves.toEqual([]);

    installFetchStub().on('/api/v1/eulen/deposits/', {
      status: 404,
      json: { error_code: 'EULEN_DEPOSIT_NOT_FOUND', message: 'gone' },
    });
    await expect(service().getDeposits()).rejects.toBeInstanceOf(EulenApiError);

    installFetchStub().on('/api/v1/eulen/user-info/', {
      status: 401,
      json: { detail: 'Authentication credentials were not provided.' },
    });
    await expect(service().getUserInfo()).rejects.toBeInstanceOf(HttpError);
  });

  it('keeps Retry-After on a Noviuz rate limit', async () => {
    installFetchStub().on('/api/v1/eulen/kyc/confirm/', {
      status: 429,
      headers: { 'retry-after': '30' },
      json: { error_code: 'NOVIUZ_RATE_LIMITED', message: 'slow down' },
    });

    await expect(service().confirmKyc('sess-1')).rejects.toMatchObject({
      errorCode: 'NOVIUZ_RATE_LIMITED',
      retryAfterSeconds: 30,
    });
  });

  it('returns the deposit matching the id when the list has more than one row', async () => {
    installFetchStub().on('/api/v1/eulen/deposits/', {
      json: {
        count: 2,
        deposits: [
          {
            deposit_id: 1,
            eulen_deposit_id: 'e-1',
            status: 'pending',
            amount_brl_cents: 100,
            depix_address: LIQUID_CONFIDENTIAL_P2WPKH.value,
            qr_copy_paste: 'other',
            qr_image_url: '',
            created: '2026-11-19T14:00:00Z',
            modified: '2026-11-19T14:00:00Z',
          },
          {
            deposit_id: 42,
            eulen_deposit_id: 'e-42',
            status: 'pending',
            amount_brl_cents: 200,
            depix_address: LIQUID_CONFIDENTIAL_P2WPKH.value,
            qr_copy_paste: 'wanted',
            qr_image_url: '',
            created: '2026-11-19T14:00:00Z',
            modified: '2026-11-19T14:00:00Z',
          },
        ],
      },
    });

    await expect(service().getDeposit(42)).resolves.toMatchObject({
      depositId: 42,
      qrCopyPaste: 'wanted',
    });
  });

  it('rejects user info whose daily limits are not numbers', async () => {
    installFetchStub().on('/api/v1/eulen/user-info/', {
      json: {
        daily_volume_in_cents: null,
        max_daily_in_cents: 1000,
        is_blocked: false,
        daily_limit_reset_time: '2026-11-20T00:00:00Z',
      },
    });

    await expect(service().getUserInfo()).rejects.toMatchObject({
      errorCode: 'EULEN_USER_INFO_API_ERROR',
    });
  });
});
