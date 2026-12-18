import {
  findLegacyMnemonic,
  mapSecureEntries,
} from '../../src/services/migration/mappers/secureStorageMapper';
import type { SecureMapperContext } from '../../src/services/migration/types';
import type { StoredWallet } from '../../src/services/storage/types';

// BIP39 test vectors (also in __tests__/kit/vectors/mnemonics.ts); never a real seed.
const M1 =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const M2 = 'legal winner thank year wave sausage worth useful legal winner thank yellow';
const M3 =
  'zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo vote';
const ID1 = '73c5da0a';
const ID2 = 'b8688df1';
const ID3 = '244c267a';
const NOW = new Date('2026-09-24T12:00:00.000Z');

const KEYPAIR = JSON.stringify({ publicKey: '02ab', secretKey: 'cd01' });
const PREIMAGE = JSON.stringify({ value: 'aa', sha256: 'bb', hash160: 'cc' });

const wallet = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  createdAt: '2026-09-23T10:18:22.123456',
  ...extra,
});

const context = (overrides: Partial<SecureMapperContext> = {}): SecureMapperContext => ({
  existingWallets: [],
  existingCurrentWalletId: null,
  existingPin: 'none',
  now: () => NOW,
  ...overrides,
});

const listOf = (plan: { index: Record<string, string> }): StoredWallet[] =>
  JSON.parse(plan.index.stored_wallets_list) as StoredWallet[];

describe('mapSecureEntries', () => {
  it('migrates one wallet with default settings', () => {
    const plan = mapSecureEntries(
      {
        stored_wallets_list: JSON.stringify([wallet(ID1, 'Main')]),
        [`wallet_mnemonic_${ID1}`]: M1,
        current_wallet_id: ID1,
      },
      context(),
    );

    expect(plan.secrets).toEqual({ [`wallet_mnemonic_${ID1}`]: M1 });
    const [main] = listOf(plan);
    expect(main).toEqual({ id: ID1, name: 'Main', createdAt: expect.any(String) });
    // Dart wrote local time without a zone; both sides parse it as local, so the instant matches
    // on any machine while the exact ISO string depends on the timezone.
    expect(new Date(main.createdAt).getTime()).toBe(new Date('2026-09-23T10:18:22.123').getTime());
    expect(plan.index.current_wallet_id).toBe(ID1);
    expect(plan.walletIds).toEqual([ID1]);
    expect(plan.counts).toMatchObject({ wallets: 1, mnemonics: 1, pin: 0, ignored: 0 });
    expect(plan.warnings).toEqual([]);
  });

  it('keeps the manual order, the active wallet and the PIN state', () => {
    const plan = mapSecureEntries(
      {
        stored_wallets_list: JSON.stringify([
          wallet(ID2, 'Savings'),
          wallet(ID1, 'Main', { description: 'backed up' }),
          wallet(ID3, 'Sink'),
        ]),
        [`wallet_mnemonic_${ID1}`]: M1,
        [`wallet_mnemonic_${ID2}`]: M2,
        [`wallet_mnemonic_${ID3}`]: M3,
        current_wallet_id: ID3,
        pin: '246813',
        pin_failed_attempts: '2',
        salt: 'x',
        biometrics_enabled: 'true',
      },
      context(),
    );

    expect(listOf(plan).map(w => w.id)).toEqual([ID2, ID1, ID3]);
    expect(listOf(plan)[1].description).toBe('backed up');
    expect(plan.index.current_wallet_id).toBe(ID3);
    expect(plan.secrets).toMatchObject({ pin: '246813', pin_failed_attempts: '2' });
    expect(plan.secrets.pin_locked_at).toBeUndefined();
    expect(plan.counts).toMatchObject({ wallets: 3, mnemonics: 3, pin: 1, ignored: 2 });
    expect(plan.walletIds).toEqual([ID2, ID1, ID3]);
  });

  it('never puts a value into warnings or counts', () => {
    const plan = mapSecureEntries(
      {
        stored_wallets_list: '{broken',
        [`wallet_mnemonic_${ID1}`]: M1,
        mnemonic: M2,
        pin: '1234567',
        boltzNormalPrivateKey_bad: 'not json',
        current_wallet_id: 'not-an-id',
      },
      context({ legacyWalletId: ID2 }),
    );
    expect(plan.warnings).toContain('currentWalletReplaced');
    const text = JSON.stringify([plan.warnings, plan.counts, plan.walletIds]);
    for (const secret of [M1, M2, 'abandon', 'legal', '1234567', 'not json', 'not-an-id']) {
      expect(text).not.toContain(secret);
    }
  });

  it("replaces a current wallet id that names no listed wallet with Flutter's", () => {
    const plan = mapSecureEntries(
      {
        stored_wallets_list: JSON.stringify([wallet(ID1, 'Main'), wallet(ID2, 'Savings')]),
        [`wallet_mnemonic_${ID1}`]: M1,
        [`wallet_mnemonic_${ID2}`]: M2,
        current_wallet_id: ID2,
      },
      context({ existingCurrentWalletId: 'deadbeef' }),
    );

    expect(plan.index.current_wallet_id).toBe(ID2);
  });

  it('reconciles with an existing aqua-neo wallet: nothing overwritten, nothing duplicated', () => {
    const existing: StoredWallet = { id: ID1, name: 'Neo', createdAt: '2026-01-01T00:00:00.000Z' };
    const plan = mapSecureEntries(
      {
        stored_wallets_list: JSON.stringify([wallet(ID2, 'Savings'), wallet(ID1, 'Main')]),
        [`wallet_mnemonic_${ID1}`]: M1,
        [`wallet_mnemonic_${ID2}`]: M2,
        current_wallet_id: ID2,
        pin: '111111',
      },
      context({ existingWallets: [existing], existingCurrentWalletId: ID1, existingPin: 'own' }),
    );

    expect(listOf(plan).map(w => w.name)).toEqual(['Neo', 'Savings']);
    expect(plan.index.current_wallet_id).toBeUndefined();
    expect(plan.secrets.pin).toBeUndefined();
    // The mnemonic write is still planned; the writer skips keys aqua-neo holds.
    expect(Object.keys(plan.secrets).sort()).toEqual([
      `wallet_mnemonic_${ID1}`,
      `wallet_mnemonic_${ID2}`,
    ]);
    expect(plan.walletIds).toEqual([ID2, ID1]);
    expect(plan.counts.wallets).toBe(1);
    expect(plan.warnings).toEqual(
      expect.arrayContaining([`walletAlreadyPresent:${ID1}`, 'pinKept']),
    );
  });

  it('copies an orphan mnemonic without resurrecting the wallet', () => {
    const plan = mapSecureEntries(
      {
        stored_wallets_list: JSON.stringify([wallet(ID1, 'Main')]),
        [`wallet_mnemonic_${ID1}`]: M1,
        [`wallet_mnemonic_${ID2}`]: M2,
      },
      context(),
    );
    expect(plan.secrets[`wallet_mnemonic_${ID2}`]).toBe(M2);
    expect(listOf(plan).map(w => w.id)).toEqual([ID1]);
    expect(plan.counts.orphanMnemonics).toBe(1);
    expect(plan.warnings).toEqual([`orphanMnemonic:${ID2}`]);
  });

  it('does not list a wallet whose mnemonic is missing', () => {
    const plan = mapSecureEntries(
      {
        stored_wallets_list: JSON.stringify([wallet(ID1, 'Main'), wallet(ID2, 'Gone')]),
        [`wallet_mnemonic_${ID1}`]: M1,
      },
      context(),
    );
    expect(listOf(plan).map(w => w.id)).toEqual([ID1]);
    expect(plan.warnings).toEqual([`walletMissingMnemonic:${ID2}`]);
  });

  it('mnemonic with a wrong word count: seed copied, wallet not listed', () => {
    const plan = mapSecureEntries(
      {
        stored_wallets_list: JSON.stringify([wallet(ID1, 'Main')]),
        [`wallet_mnemonic_${ID1}`]: `${M1} extra`,
      },
      context(),
    );
    expect(plan.secrets[`wallet_mnemonic_${ID1}`]).toBe(`${M1} extra`);
    expect(plan.index.stored_wallets_list).toBeUndefined();
    expect(plan.index.current_wallet_id).toBeUndefined();
    expect(plan.warnings).toEqual([`mnemonicWordCount:${ID1}`]);
  });

  it('mnemonic with a bad checksum is listed with a warning (funds first)', () => {
    const badChecksum = M1.replace(/about$/, 'abandon');
    const plan = mapSecureEntries(
      {
        stored_wallets_list: JSON.stringify([wallet(ID1, 'Main')]),
        [`wallet_mnemonic_${ID1}`]: badChecksum,
      },
      context(),
    );
    expect(listOf(plan).map(w => w.id)).toEqual([ID1]);
    expect(plan.warnings).toEqual([`mnemonicInvalid:${ID1}`]);
  });

  it('treats an empty value as absent, warns, and never plans an empty write', () => {
    const plan = mapSecureEntries(
      {
        stored_wallets_list: JSON.stringify([wallet(ID1, 'A')]),
        [`wallet_mnemonic_${ID1}`]: '',
        mnemonic: '',
        boltzNormalPrivateKey_x: '',
      },
      context({ legacyWalletId: ID2 }),
    );
    expect(plan.secrets).toEqual({});
    expect(plan.index).toEqual({});
    expect(plan.warnings).toEqual(
      expect.arrayContaining([
        `emptyValue:wallet_mnemonic_${ID1}`,
        'emptyValue:mnemonic',
        'emptyValue:boltzNormalPrivateKey_x',
        `walletMissingMnemonic:${ID1}`,
      ]),
    );
    expect(plan.counts.skipped).toBe(4);
  });

  it('malformed wallet list keeps the seeds as orphans', () => {
    const plan = mapSecureEntries(
      {
        stored_wallets_list: '[{"id":',
        [`wallet_mnemonic_${ID1}`]: M1,
        [`wallet_mnemonic_${ID2}`]: M2,
      },
      context(),
    );
    expect(Object.keys(plan.secrets).sort()).toEqual([
      `wallet_mnemonic_${ID1}`,
      `wallet_mnemonic_${ID2}`,
    ]);
    expect(plan.index).toEqual({});
    expect(plan.warnings).toEqual(
      expect.arrayContaining([
        'walletListMalformed',
        `orphanMnemonic:${ID1}`,
        `orphanMnemonic:${ID2}`,
      ]),
    );
  });

  it('skips list entries with an invalid or duplicate id', () => {
    const plan = mapSecureEntries(
      {
        stored_wallets_list: JSON.stringify([
          { id: 'nope', name: 'x', createdAt: '' },
          wallet(ID1, 'A'),
          wallet(ID1, 'B'),
        ]),
        [`wallet_mnemonic_${ID1}`]: M1,
      },
      context(),
    );
    expect(listOf(plan).map(w => w.name)).toEqual(['A']);
    expect(plan.warnings).toEqual(['walletEntryInvalid:0', 'walletEntryInvalid:2']);
  });

  describe('legacy flat mnemonic', () => {
    it('becomes "Main Wallet" under the derived id', () => {
      const plan = mapSecureEntries({ mnemonic: M1 }, context({ legacyWalletId: ID1 }));
      expect(plan.secrets).toEqual({ [`wallet_mnemonic_${ID1}`]: M1 });
      expect(listOf(plan)).toEqual([
        { id: ID1, name: 'Main Wallet', createdAt: NOW.toISOString() },
      ]);
      expect(plan.index.current_wallet_id).toBe(ID1);
      expect(plan.counts).toMatchObject({ wallets: 1, legacyMnemonic: 1 });
    });

    it('is skipped when a listed wallet already carries the same phrase', () => {
      const plan = mapSecureEntries(
        {
          mnemonic: ` ${M1}  `,
          stored_wallets_list: JSON.stringify([wallet(ID1, 'Main')]),
          [`wallet_mnemonic_${ID1}`]: M1,
        },
        context({ legacyWalletId: ID1 }),
      );
      expect(listOf(plan)).toHaveLength(1);
      expect(plan.counts.legacyMnemonic).toBe(0);
      expect(plan.warnings).toEqual([`legacyMnemonicDuplicate:${ID1}`]);
    });

    it('is not a duplicate of a phrase that differs only in case: that is another seed', () => {
      const plan = mapSecureEntries(
        {
          mnemonic: M1.toUpperCase(),
          stored_wallets_list: JSON.stringify([wallet(ID1, 'Main')]),
          [`wallet_mnemonic_${ID1}`]: M1,
        },
        context(),
      );
      expect(plan.secrets.mnemonic).toBe(M1.toUpperCase());
      expect(plan.warnings).toEqual(['legacyMnemonicNoId']);
    });

    it('is parked under its own key when Flutter lists its id under another phrase', () => {
      const plan = mapSecureEntries(
        {
          stored_wallets_list: JSON.stringify([wallet(ID1, 'A')]),
          [`wallet_mnemonic_${ID1}`]: M2,
          mnemonic: M1,
        },
        context({ legacyWalletId: ID1 }),
      );
      expect(plan.secrets[`wallet_mnemonic_${ID1}`]).toBe(M2);
      expect(plan.secrets.mnemonic).toBe(M1);
      expect(plan.walletIds).toEqual([ID1]);
      expect(plan.warnings).toEqual([`legacyMnemonicConflict:${ID1}`]);
    });

    it('is parked when the listed phrase under its id has the wrong word count', () => {
      const plan = mapSecureEntries(
        {
          stored_wallets_list: JSON.stringify([wallet(ID1, 'A')]),
          [`wallet_mnemonic_${ID1}`]: 'abandon abandon',
          mnemonic: M1,
        },
        context({ legacyWalletId: ID1 }),
      );
      expect(plan.secrets).toEqual({ [`wallet_mnemonic_${ID1}`]: 'abandon abandon', mnemonic: M1 });
      expect(plan.index).toEqual({});
      expect(plan.walletIds).toEqual([]);
      expect(plan.warnings).toEqual([`mnemonicWordCount:${ID1}`, `legacyMnemonicConflict:${ID1}`]);
    });

    it('is parked when an unlisted key under its id holds another phrase', () => {
      const plan = mapSecureEntries(
        { [`wallet_mnemonic_${ID1}`]: M2, mnemonic: M1 },
        context({ legacyWalletId: ID1 }),
      );
      expect(plan.secrets).toEqual({ mnemonic: M1, [`wallet_mnemonic_${ID1}`]: M2 });
      expect(plan.index).toEqual({});
      expect(plan.counts).toMatchObject({
        wallets: 0,
        mnemonics: 2,
        orphanMnemonics: 2,
        legacyMnemonic: 0,
      });
      expect(plan.warnings).toEqual([`legacyMnemonicConflict:${ID1}`, `orphanMnemonic:${ID1}`]);
    });

    it('is kept under its own key, unlisted, when no id was derived', () => {
      const plan = mapSecureEntries({ mnemonic: M1 }, context());
      expect(plan.secrets).toEqual({ mnemonic: M1 });
      expect(plan.index).toEqual({});
      expect(plan.counts).toMatchObject({ mnemonics: 1, orphanMnemonics: 1, legacyMnemonic: 0 });
      expect(plan.warnings).toEqual(['legacyMnemonicNoId']);
    });

    it('is listed after the Flutter wallets, with a checksum warning when it needs one', () => {
      const badChecksum = M1.replace(/about$/, 'abandon');
      const plan = mapSecureEntries(
        {
          stored_wallets_list: JSON.stringify([wallet(ID2, 'A')]),
          [`wallet_mnemonic_${ID2}`]: M2,
          mnemonic: ` ${badChecksum} `,
        },
        context({ legacyWalletId: ID1 }),
      );
      expect(listOf(plan).map(w => w.name)).toEqual(['A', 'Main Wallet']);
      expect(plan.secrets[`wallet_mnemonic_${ID1}`]).toBe(badChecksum);
      expect(plan.index.current_wallet_id).toBe(ID2);
      expect(plan.warnings).toEqual([`mnemonicInvalid:${ID1}`]);
    });

    it('counts a legacy wallet aqua-neo already holds as present', () => {
      const existing: StoredWallet = {
        id: ID1,
        name: 'Neo',
        createdAt: '2026-01-01T00:00:00.000Z',
      };
      const plan = mapSecureEntries(
        { mnemonic: M1 },
        context({ existingWallets: [existing], existingCurrentWalletId: ID1, legacyWalletId: ID1 }),
      );
      expect(plan.secrets).toEqual({});
      expect(plan.walletIds).toEqual([ID1]);
      expect(plan.warnings).toEqual([`walletAlreadyPresent:${ID1}`]);
    });

    it('findLegacyMnemonic returns the normalised phrase only when it is not already stored', () => {
      expect(findLegacyMnemonic({ mnemonic: M1 })).toBe(M1);
      expect(findLegacyMnemonic({ mnemonic: ` ${M1}  ` })).toBe(M1);
      expect(findLegacyMnemonic({ mnemonic: M1, [`wallet_mnemonic_${ID1}`]: `${M1} ` })).toBeNull();
      expect(findLegacyMnemonic({})).toBeNull();
    });
  });

  describe('PIN counter and lock timestamp', () => {
    const base = {
      stored_wallets_list: JSON.stringify([wallet(ID1, 'Main')]),
      [`wallet_mnemonic_${ID1}`]: M1,
    };

    it('copies a counter in range and normalises the lock timestamp', () => {
      const plan = mapSecureEntries(
        {
          ...base,
          pin: '246813',
          pin_failed_attempts: '10',
          pin_locked_at: '2026-09-20T09:00:00.000000',
        },
        context(),
      );
      expect(plan.secrets).toMatchObject({ pin: '246813', pin_failed_attempts: '10' });
      expect(plan.secrets.pin_locked_at.endsWith('Z')).toBe(true);
      expect(new Date(plan.secrets.pin_locked_at).getTime()).toBe(
        new Date('2026-09-20T09:00:00.000').getTime(),
      );
    });

    it('normalises an unusable counter to 0 and drops an unparsable lock', () => {
      const plan = mapSecureEntries(
        { ...base, pin: '246813', pin_failed_attempts: 'many', pin_locked_at: 'yesterday' },
        context(),
      );
      expect(plan.secrets.pin_failed_attempts).toBe('0');
      expect(plan.secrets.pin_locked_at).toBeUndefined();
    });

    it('keeps a lockout whose counter ran past the cap', () => {
      const plan = mapSecureEntries(
        { ...base, pin: '246813', pin_failed_attempts: '12', pin_locked_at: '2026-09-20T09:00:00' },
        context(),
      );
      expect(plan.secrets.pin_failed_attempts).toBe('10');
      expect(plan.secrets.pin_locked_at).toBeDefined();
    });

    it('skips everything when the PIN is malformed', () => {
      const plan = mapSecureEntries({ ...base, pin: '12345', pin_failed_attempts: '1' }, context());
      expect(plan.secrets.pin).toBeUndefined();
      expect(plan.secrets.pin_failed_attempts).toBeUndefined();
      expect(plan.warnings).toEqual(['pinMalformed']);
      expect(plan.counts.skipped).toBe(1);
    });

    it('plans and counts the PIN an earlier attempt already wrote, as on a first run', () => {
      const entries = {
        ...base,
        pin: '246813',
        pin_failed_attempts: '2',
        pin_locked_at: '2026-09-20T09:00:00.000000',
      };
      const firstRun = mapSecureEntries(entries, context());
      const resumed = mapSecureEntries(entries, context({ existingPin: 'fromFlutter' }));
      expect(resumed.secrets).toEqual(firstRun.secrets);
      expect(resumed.counts.pin).toBe(1);
      expect(resumed.warnings).not.toContain('pinKept');
    });
  });

  it('picks the first migrated wallet when the active one did not migrate', () => {
    const plan = mapSecureEntries(
      {
        stored_wallets_list: JSON.stringify([wallet(ID1, 'A'), wallet(ID2, 'B')]),
        [`wallet_mnemonic_${ID1}`]: M1,
        [`wallet_mnemonic_${ID2}`]: M2,
        current_wallet_id: ID3,
      },
      context(),
    );
    expect(plan.index.current_wallet_id).toBe(ID1);
    expect(plan.warnings).toContain(`currentWalletReplaced:${ID3}`);
  });

  it('prefers a wallet whose mnemonic passes its checksum as the fallback current wallet', () => {
    const plan = mapSecureEntries(
      {
        stored_wallets_list: JSON.stringify([wallet(ID1, 'A'), wallet(ID2, 'B')]),
        [`wallet_mnemonic_${ID1}`]: M1.replace(/about$/, 'abandon'),
        [`wallet_mnemonic_${ID2}`]: M2,
      },
      context(),
    );
    expect(plan.index.current_wallet_id).toBe(ID2);
    expect(plan.warnings).toEqual([`mnemonicInvalid:${ID1}`]);
  });

  describe('Jan3 tokens', () => {
    const token = JSON.stringify({ access: 'a.b.c', refresh: 'd.e.f' });
    const list = JSON.stringify([
      wallet(ID1, 'Main', { authToken: { access: 'old', refresh: 'old' } }),
    ]);

    it('prefers the per-wallet key over the copy on the list entry', () => {
      const plan = mapSecureEntries(
        {
          stored_wallets_list: list,
          [`wallet_mnemonic_${ID1}`]: M1,
          [`jan3_auth_token_${ID1}`]: token,
          jan3_auth_token: 'legacy',
        },
        context(),
      );
      expect(plan.secrets[`jan3_auth_token_${ID1}`]).toBe(token);
      expect(plan.counts).toMatchObject({ jan3Tokens: 1, ignored: 1 });
    });

    it('hoists the list copy when the key is absent and drops a malformed key', () => {
      const hoisted = mapSecureEntries(
        { stored_wallets_list: list, [`wallet_mnemonic_${ID1}`]: M1 },
        context(),
      );
      expect(JSON.parse(hoisted.secrets[`jan3_auth_token_${ID1}`])).toEqual({
        access: 'old',
        refresh: 'old',
      });

      const malformed = mapSecureEntries(
        {
          stored_wallets_list: JSON.stringify([wallet(ID1, 'Main')]),
          [`wallet_mnemonic_${ID1}`]: M1,
          [`jan3_auth_token_${ID1}`]: '{"access":1}',
        },
        context(),
      );
      expect(malformed.secrets[`jan3_auth_token_${ID1}`]).toBeUndefined();
      expect(malformed.warnings).toEqual([`jan3TokenMalformed:${ID1}`]);
    });

    it('drops a token whose wallet did not migrate', () => {
      const plan = mapSecureEntries({ [`jan3_auth_token_${ID2}`]: token }, context());
      expect(plan.secrets).toEqual({});
      expect(plan.warnings).toEqual([`jan3TokenOrphan:${ID2}`]);
      expect(plan.counts.skipped).toBe(1);
    });
  });

  it('copies v2 Boltz secrets verbatim, even with an odd shape, and skips v0', () => {
    // A submarine preimage carries no value until the invoice is paid; a reverse one always does.
    const submarinePreimage = JSON.stringify({ value: '', sha256: 'bb', hash160: 'cc' });
    const plan = mapSecureEntries(
      {
        boltzNormalPrivateKey_Swap0001: KEYPAIR,
        boltzNormalPreImage_Swap0001: submarinePreimage,
        boltzReversePrivateKey_r1: KEYPAIR,
        boltzReversePreImage_r1: PREIMAGE,
        boltzReversePreImage_r2: '{"value":"aa"}',
        boltzReversePreImage_r3: submarinePreimage,
        boltzSecureData_old: '{}',
        boltzNormalSecureData_old2: '{}',
        boltzNormalPrivateKey_: 'no swap id',
      },
      context(),
    );
    expect(plan.secrets).toEqual({
      boltzNormalPrivateKey_Swap0001: KEYPAIR,
      boltzNormalPreImage_Swap0001: submarinePreimage,
      boltzReversePrivateKey_r1: KEYPAIR,
      boltzReversePreImage_r1: PREIMAGE,
      boltzReversePreImage_r2: '{"value":"aa"}',
      boltzReversePreImage_r3: submarinePreimage,
    });
    expect(plan.counts).toMatchObject({ boltzSecrets: 6, skipped: 2, ignored: 1 });
    expect(plan.warnings).toEqual(
      expect.arrayContaining([
        'boltzMalformed:boltzReversePreImage_r2',
        'boltzMalformed:boltzReversePreImage_r3',
        'boltzV0:boltzSecureData_old',
        'boltzV0:boltzNormalSecureData_old2',
      ]),
    );
    expect(plan.warnings).not.toContain('boltzMalformed:boltzNormalPreImage_Swap0001');
    expect(plan.warnings).not.toContain('boltzMalformed:boltzReversePreImage_r1');
  });

  it('copies a Jan3 profile only in the API shape, otherwise drops it', () => {
    const profile = {
      id: '7',
      email: 'a@b.c',
      is_active: true,
      date_joined: '2026-01-01T00:00:00Z',
      is_staff: false,
      groups: [1],
    };
    const plan = mapSecureEntries(
      {
        stored_wallets_list: JSON.stringify([
          wallet(ID1, 'A', { profileResponse: profile }),
          wallet(ID2, 'B', { profileResponse: { id: '8', isActive: true } }),
        ]),
        [`wallet_mnemonic_${ID1}`]: M1,
        [`wallet_mnemonic_${ID2}`]: M2,
      },
      context(),
    );
    const [a, b] = listOf(plan);
    expect(a.profileResponse).toMatchObject({
      id: '7',
      email: 'a@b.c',
      is_active: true,
      is_superuser: false,
      groups: [1],
      user_permissions: [],
      new_addresses_needed: 0,
    });
    expect(b.profileResponse).toBeUndefined();
    expect(plan.warnings).toEqual([`profileDropped:${ID2}`]);
  });

  it('normalises createdAt and falls back to now', () => {
    const plan = mapSecureEntries(
      {
        stored_wallets_list: JSON.stringify([
          wallet(ID1, 'A', { createdAt: '2026-09-23T10:18:22.123456' }),
          wallet(ID2, 'B', { createdAt: 'never' }),
        ]),
        [`wallet_mnemonic_${ID1}`]: M1,
        [`wallet_mnemonic_${ID2}`]: M2,
      },
      context(),
    );
    const [a, b] = listOf(plan);
    expect(Number.isNaN(Date.parse(a.createdAt))).toBe(false);
    expect(a.createdAt.endsWith('Z')).toBe(true);
    expect(b.createdAt).toBe(NOW.toISOString());
  });
});
