import { walletSettingsService } from '../../src/services/settings/WalletSettingsService';
import {
  clearIdentityConflict,
  clearKycSession,
  readDepositQuote,
  readIdentityConflict,
  readKycSession,
  saveDepositQuote,
  writeIdentityConflict,
  writeKycSession,
  type EulenKycSessionRecord,
} from '../../src/services/depix/eulenLocalState';
import { logger } from '../../src/utils/logger';
import { withRealDatabase } from '../kit/helpers';
import { upsertEavRow } from '../../src/services/settings/eav';
import { TABLES } from '../../src/services/database/schema';
import { EULEN_KYC_SESSION_PROP } from '../../src/services/settings/internalWalletProps';

const WALLET_ID = '73c5da0a';
const USER_ID = 'jan3-user';
const OTHER_USER_ID = 'jan3-other';

const session = (): EulenKycSessionRecord => ({
  jan3UserId: USER_ID,
  sessionId: 'sess-1',
  amountBrlCents: 600,
  destinationWallet: 'lq1qqexample',
  verificationMethods: ['pix'],
  createdAt: '2026-11-19T14:00:00.000Z',
});

describe('Eulen local state', () => {
  withRealDatabase();

  it('round-trips a pix session and an identity-conflict flag without treating them as settings', async () => {
    expect(await readKycSession(WALLET_ID, USER_ID)).toBeNull();
    await writeKycSession(WALLET_ID, session());
    expect(await readKycSession(WALLET_ID, USER_ID)).toEqual(session());

    await writeIdentityConflict(WALLET_ID, USER_ID);
    expect(await readIdentityConflict(WALLET_ID, USER_ID)).toBe(true);

    logger.clearHistory();
    await walletSettingsService.getSettings(WALLET_ID);
    expect(
      logger.getEntries().filter(entry => entry.message.includes('Unknown wallet setting')),
    ).toEqual([]);

    await clearKycSession(WALLET_ID, USER_ID);
    await clearIdentityConflict(WALLET_ID, USER_ID);
    expect(await readKycSession(WALLET_ID, USER_ID)).toBeNull();
    expect(await readIdentityConflict(WALLET_ID, USER_ID)).toBe(false);
  });

  it('ignores a session row that is not the pix body we stored', async () => {
    await upsertEavRow(
      TABLES.walletSettings,
      { column: 'wallet_id', value: WALLET_ID },
      EULEN_KYC_SESSION_PROP,
      '{',
    );
    expect(await readKycSession(WALLET_ID, USER_ID)).toBeNull();
  });

  it('keeps the latest quote per deposit and drops the oldest past fifty', async () => {
    for (let depositId = 1; depositId <= 51; depositId += 1) {
      await saveDepositQuote(WALLET_ID, USER_ID, {
        depositId,
        netAmountBrlCents: 100,
        grossAmountBrlCents: 199,
        extraChargesBrlCents: 99,
        savedAt: new Date(depositId).toISOString(),
      });
    }

    expect(await readDepositQuote(WALLET_ID, USER_ID, 1)).toBeNull();
    expect(await readDepositQuote(WALLET_ID, USER_ID, 51)).toMatchObject({
      grossAmountBrlCents: 199,
    });

    await saveDepositQuote(WALLET_ID, USER_ID, {
      depositId: 51,
      netAmountBrlCents: 200,
      grossAmountBrlCents: 299,
      extraChargesBrlCents: 99,
      savedAt: '2026-11-19T14:00:00.000Z',
    });
    expect((await readDepositQuote(WALLET_ID, USER_ID, 51))?.netAmountBrlCents).toBe(200);
  });

  it('ignores a session, conflict flag and quotes stored for another JAN3 account', async () => {
    await writeKycSession(WALLET_ID, session());
    await writeIdentityConflict(WALLET_ID, USER_ID);
    await saveDepositQuote(WALLET_ID, USER_ID, {
      depositId: 7,
      netAmountBrlCents: 100,
      grossAmountBrlCents: 199,
      extraChargesBrlCents: 99,
      savedAt: '2026-11-19T14:00:00.000Z',
    });

    expect(await readKycSession(WALLET_ID, OTHER_USER_ID)).toBeNull();
    expect(await readIdentityConflict(WALLET_ID, OTHER_USER_ID)).toBe(false);
    expect(await readDepositQuote(WALLET_ID, OTHER_USER_ID, 7)).toBeNull();

    await clearIdentityConflict(WALLET_ID, OTHER_USER_ID);
    await clearKycSession(WALLET_ID, OTHER_USER_ID);
    expect(await readIdentityConflict(WALLET_ID, USER_ID)).toBe(true);
    expect(await readKycSession(WALLET_ID, USER_ID)).toEqual(session());
  });
});
