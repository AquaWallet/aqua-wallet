import {
  classifySecureKey,
  describeSecureKey,
} from '../../src/services/migration/inspection/secureKeyDetails';
import type { SecureKeyDetailInput } from '../../src/services/migration/inspection/secureKeyDetails';

// BIP39 test vectors (also in __tests__/kit/vectors/mnemonics.ts); never a real seed.
const M1 =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const M2 = 'legal winner thank year wave sausage worth useful legal winner thank yellow';
const ID1 = '73c5da0a';
const ID2 = 'b8688df1';

const KEYPAIR = JSON.stringify({
  publicKey: '02'.padEnd(66, 'a'),
  secretKey: 'cd'.padEnd(64, '1'),
});
const SUBMARINE_PREIMAGE = JSON.stringify({ value: '', sha256: 'bb', hash160: 'cc' });

const input = (overrides: Partial<SecureKeyDetailInput> & { flutterKey: string }) => ({
  flutterValue: '',
  aquaNeoKey: overrides.flutterKey,
  aquaNeoValue: null,
  aquaNeoWallets: [],
  ...overrides,
});

describe('classifySecureKey', () => {
  it.each([
    ['stored_wallets_list', 'walletList'],
    ['current_wallet_id', 'currentWalletId'],
    [`wallet_mnemonic_${ID1}`, 'mnemonic'],
    ['mnemonic', 'legacyMnemonic'],
    ['pin', 'pin'],
    ['pin_failed_attempts', 'pinAttempts'],
    ['pin_locked_at', 'pinLockedAt'],
    [`jan3_auth_token_${ID1}`, 'jan3Token'],
    ['boltzNormalPrivateKey_Swap0001', 'boltzKeypair'],
    ['boltzReversePreImage_r1', 'boltzPreimage'],
    ['boltzSecureData_old', 'boltzV0'],
    ['boltzNormalSecureData_old', 'boltzV0'],
    ['jan3_auth_token', 'notMigrated'],
    ['biometrics_enabled', 'notMigrated'],
    ['salt', 'notMigrated'],
  ])('%s -> %s', (key, kind) => {
    expect(classifySecureKey(key)).toBe(kind);
  });
});

describe('describeSecureKey', () => {
  const list = (ids: string[]) =>
    JSON.stringify(ids.map((id, index) => ({ id, name: `W${index + 1}`, createdAt: 'x' })));

  it('reports the wallet list by ids and order, not by bytes', () => {
    const detail = describeSecureKey(
      input({
        flutterKey: 'stored_wallets_list',
        flutterValue: list([ID2, ID1]),
        aquaNeoValue: JSON.stringify([
          { id: ID2, name: 'W1', createdAt: '2026-09-24T00:00:00.000Z' },
          { id: ID1, name: 'W2', createdAt: '2026-09-24T00:00:00.000Z' },
        ]),
        aquaNeoWallets: [
          { id: ID2, name: 'W1' },
          { id: ID1, name: 'W2' },
        ],
      }),
    );
    expect(detail.kind).toBe('walletList');
    expect(detail.comparison).toBe('identical');
    expect(detail.facts).toEqual(['2 wallets', `1. W1 ${ID2}`, `2. W2 ${ID1}`]);
  });

  it('marks a wallet list as differing when aqua-neo holds more or another order', () => {
    const detail = describeSecureKey(
      input({
        flutterKey: 'stored_wallets_list',
        flutterValue: list([ID1]),
        aquaNeoValue: list([ID2, ID1]),
        aquaNeoWallets: [
          { id: ID2, name: 'Neo' },
          { id: ID1, name: 'W1' },
        ],
      }),
    );
    expect(detail.comparison).toBe('differs');
    expect(detail.facts).toEqual([
      '1 wallet',
      `1. W1 ${ID1}`,
      `aqua-neo order: Neo ${ID2}, W1 ${ID1}`,
    ]);
  });

  it('flags a listed wallet that aqua-neo does not hold', () => {
    const detail = describeSecureKey(
      input({
        flutterKey: 'stored_wallets_list',
        flutterValue: list([ID1, ID2]),
        aquaNeoValue: list([ID1]),
        aquaNeoWallets: [{ id: ID1, name: 'W1' }],
      }),
    );
    expect(detail.comparison).toBe('differs');
    expect(detail.facts).toEqual([
      '2 wallets',
      `1. W1 ${ID1}`,
      `2. W2 ${ID2} - not in aqua-neo`,
      `aqua-neo order: W1 ${ID1}`,
    ]);
  });

  it('compares the current wallet id by value and names both sides', () => {
    const same = describeSecureKey(
      input({
        flutterKey: 'current_wallet_id',
        flutterValue: ID1,
        aquaNeoValue: ID1,
        aquaNeoWallets: [{ id: ID1, name: 'Main' }],
      }),
    );
    expect(same.comparison).toBe('identical');
    expect(same.facts).toEqual([`Flutter: ${ID1} Main`, `aqua-neo: ${ID1} Main`]);

    const kept = describeSecureKey(
      input({
        flutterKey: 'current_wallet_id',
        flutterValue: ID1,
        aquaNeoValue: ID2,
        aquaNeoWallets: [
          { id: ID1, name: 'Main' },
          { id: ID2, name: 'Neo' },
        ],
      }),
    );
    expect(kept.comparison).toBe('differs');
    expect(kept.facts).toEqual([`Flutter: ${ID1} Main`, `aqua-neo: ${ID2} Neo`]);
  });

  it('describes a mnemonic by word count only', () => {
    const detail = describeSecureKey(
      input({ flutterKey: `wallet_mnemonic_${ID1}`, flutterValue: M1, aquaNeoValue: M1 }),
    );
    expect(detail.comparison).toBe('identical');
    expect(detail.facts).toEqual(['12 words']);
    expect(JSON.stringify(detail)).not.toContain('abandon');

    const changed = describeSecureKey(
      input({ flutterKey: `wallet_mnemonic_${ID1}`, flutterValue: M1, aquaNeoValue: M2 }),
    );
    expect(changed.comparison).toBe('differs');
  });

  it('describes the legacy phrase with its derived id and compares the normalised phrase', () => {
    const detail = describeSecureKey(
      input({
        flutterKey: 'mnemonic',
        flutterValue: ` ${M1}  `,
        aquaNeoKey: `wallet_mnemonic_${ID1}`,
        aquaNeoValue: M1,
      }),
    );
    expect(detail.kind).toBe('legacyMnemonic');
    expect(detail.aquaNeoKey).toBe(`wallet_mnemonic_${ID1}`);
    expect(detail.comparison).toBe('identical');
    expect(detail.facts).toEqual(['12 words', `derived id ${ID1}`]);

    const underived = describeSecureKey(
      input({ flutterKey: 'mnemonic', flutterValue: 'abandon abandon', aquaNeoKey: null }),
    );
    expect(underived.comparison).toBe('notApplicable');
    expect(underived.facts).toEqual(['2 words', 'id could not be derived']);
  });

  it('describes the PIN trio without the PIN itself', () => {
    const pin = describeSecureKey(
      input({ flutterKey: 'pin', flutterValue: '246813', aquaNeoValue: '246813' }),
    );
    const other = describeSecureKey(
      input({ flutterKey: 'pin', flutterValue: '246813', aquaNeoValue: '111111' }),
    );
    expect(pin.comparison).toBe('notApplicable');
    expect(pin.facts).toEqual(['6 digits', 'aqua-neo: passcode set']);
    expect(other).toEqual(pin);
    expect(JSON.stringify(pin)).not.toContain('246813');

    const attempts = describeSecureKey(
      input({ flutterKey: 'pin_failed_attempts', flutterValue: '2', aquaNeoValue: '2' }),
    );
    expect(attempts.facts).toEqual(['value 2']);

    const cleared = describeSecureKey(
      input({ flutterKey: 'pin_failed_attempts', flutterValue: '0', aquaNeoValue: null }),
    );
    expect(cleared.comparison).toBe('notApplicable');
    expect(cleared.facts).toEqual(['value 0', 'aqua-neo clears it after a successful unlock']);

    const lockedAt = describeSecureKey(
      input({
        flutterKey: 'pin_locked_at',
        flutterValue: '2026-09-23T12:17:00.000000',
        aquaNeoValue: new Date('2026-09-23T12:17:00.000').toISOString(),
      }),
    );
    expect(lockedAt.comparison).toBe('identical');
    expect(lockedAt.facts).toEqual(['value 2026-09-23T12:17:00.000000']);
  });

  it('describes a Jan3 token by its shape', () => {
    const token = JSON.stringify({ access: 'a', refresh: 'r' });
    const detail = describeSecureKey(
      input({ flutterKey: `jan3_auth_token_${ID1}`, flutterValue: token, aquaNeoValue: token }),
    );
    expect(detail.comparison).toBe('identical');
    expect(detail.facts).toEqual(['access and refresh present']);
  });

  it('describes Boltz secrets by swap id, kind and shape', () => {
    const keypair = describeSecureKey(
      input({
        flutterKey: 'boltzNormalPrivateKey_Swap0001',
        flutterValue: KEYPAIR,
        aquaNeoValue: KEYPAIR,
      }),
    );
    expect(keypair.comparison).toBe('identical');
    expect(keypair.facts).toEqual([
      'swap Swap0001',
      'submarine',
      'publicKey 66 hex, secretKey 64 hex',
    ]);

    const preimage = describeSecureKey(
      input({
        flutterKey: 'boltzNormalPreImage_Swap0001',
        flutterValue: SUBMARINE_PREIMAGE,
        aquaNeoValue: null,
      }),
    );
    expect(preimage.comparison).toBe('absent');
    expect(preimage.facts).toEqual([
      'swap Swap0001',
      'submarine',
      'sha256 and hash160 present, value empty',
    ]);

    const reverse = describeSecureKey(
      input({
        flutterKey: 'boltzReversePreImage_r1',
        flutterValue: JSON.stringify({ value: 'aa', sha256: 'bb', hash160: 'cc' }),
        aquaNeoValue: JSON.stringify({ value: 'aa', sha256: 'bb', hash160: 'cc' }),
      }),
    );
    expect(reverse.facts).toEqual([
      'swap r1',
      'reverse',
      'sha256 and hash160 present, value present',
    ]);
  });

  it('labels keys the migration leaves alone', () => {
    const v0 = describeSecureKey(
      input({ flutterKey: 'boltzSecureData_old', flutterValue: '{}', aquaNeoKey: null }),
    );
    expect(v0.comparison).toBe('notApplicable');
    expect(v0.facts).toEqual(['v0 swap data, not migrated']);

    const ignored = describeSecureKey(
      input({ flutterKey: 'biometrics_enabled', flutterValue: 'true', aquaNeoKey: null }),
    );
    expect(ignored.comparison).toBe('notApplicable');
    expect(ignored.facts).toEqual(['not migrated by design']);
  });
});
