import { installFetchStub } from '../kit/fakes/fetchStub';
import { expectNoSecretsLogged, secretEncodings, withRealDatabase } from '../kit/helpers';
import { databaseService, TABLES } from '../../src/services/database';
import { logger } from '../../src/utils/logger';

describe('FetchStub', () => {
  it('serves queued json and text replies in order and records every request', async () => {
    const stub = installFetchStub().on(
      '/quote',
      { json: { rate: 1.5 } },
      { status: 503, text: 'busy' },
    );

    const first = await fetch('https://api.test/quote?pair=btc', {
      method: 'post',
      headers: { 'X-Key': 'k1' },
      body: '{"amount":1}',
    });
    const second = await fetch(new URL('https://api.test/quote'));

    expect([first.ok, first.status, first.headers.get('content-type')]).toEqual([
      true,
      200,
      'application/json',
    ]);
    expect(await first.json()).toStrictEqual({ rate: 1.5 });
    expect([second.ok, second.status, await second.text()]).toEqual([false, 503, 'busy']);
    expect(stub.calls).toEqual([
      {
        url: 'https://api.test/quote?pair=btc',
        method: 'POST',
        headers: { 'x-key': 'k1' },
        body: '{"amount":1}',
      },
      { url: 'https://api.test/quote', method: 'GET', headers: {}, body: null },
    ]);
  });

  it('rejects an unmatched request, a spent queue and an aborted reply, and records them all', async () => {
    const stub = installFetchStub()
      .on(/\/rates$/, { json: [] })
      .on('/slow', { abort: true });
    await fetch('https://api.test/rates');

    await expect(fetch('https://api.test/rates')).rejects.toThrow(
      'no reply left for GET https://api.test/rates',
    );
    await expect(fetch('https://other.test/')).rejects.toThrow(
      'unexpected GET https://other.test/',
    );
    const aborted = await fetch('https://api.test/slow').catch((error: unknown) => error);
    expect(aborted instanceof Error && aborted.name).toBe('AbortError');
    expect(stub.calls).toHaveLength(4);
  });

  it('fails assertNeverCalled only for a recorded request', async () => {
    const stub = installFetchStub().on('decoder.test', { json: {} });
    await fetch('https://decoder.test/v1');

    expect(() => stub.assertNeverCalled('other.test')).not.toThrow();
    expect(() => stub.assertNeverCalled(/decoder\.test/)).toThrow();
  });
});

describe('expectNoSecretsLogged', () => {
  it('fails on a secret in a message or nested in a logged object, and passes otherwise', () => {
    logger.clearHistory();
    logger.warn('KitProbe', 'saved key', { key: 'wallet_mnemonic_abc' });
    logger.log('KitProbe', 'restore payload', { swap: { keys: { preimage: 'deep-secret' } } });

    expect(() => expectNoSecretsLogged(['wallet_mnemonic_abc'])).toThrow('saved key');
    expect(() => expectNoSecretsLogged(['deep-secret'])).toThrow('restore payload');
    expect(() => expectNoSecretsLogged(['legal winner'])).not.toThrow();
  });
});

describe('secretEncodings', () => {
  it.each([
    ['hex', '0102ff'],
    ['a decimal list', '1,2,255'],
    ['JSON', '{"0":1,"1":2,"2":255}'],
  ])('lets expectNoSecretsLogged catch key bytes logged as %s', (_label, logged) => {
    logger.clearHistory();
    logger.log('KitProbe', `key ${logged}`);

    expect(() => expectNoSecretsLogged(secretEncodings(Uint8Array.of(1, 2, 255)))).toThrow(
      'KitProbe',
    );
  });
});

describe('withRealDatabase', () => {
  withRealDatabase();

  const count = async (): Promise<number> => {
    const rows = await databaseService.query(`SELECT COUNT(*) AS n FROM ${TABLES.appSettings}`);
    return Number(rows[0].n);
  };

  it('runs real SQL against the schema', async () => {
    await databaseService.mutate([TABLES.appSettings], async tx => {
      tx.execute(`INSERT INTO ${TABLES.appSettings} (prop_name, prop_value) VALUES (?, ?)`, [
        'kit_probe',
        '1',
      ]);
    });

    expect(await count()).toBe(1);
  });

  it('gives the next test a fresh database', async () => {
    expect(await count()).toBe(0);
  });
});
