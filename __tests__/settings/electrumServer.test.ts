import {
  validateElectrumUrl,
  ELECTRUM_URL_REGEX,
} from '../../src/screens/settings/electrumServerValidation';

describe('validateElectrumUrl', () => {
  describe('valid URLs', () => {
    it('accepts bare hostname with port', () => {
      expect(validateElectrumUrl('blockstream.info:700')).toBe(true);
    });

    it('accepts bare hostname with TLS port', () => {
      expect(validateElectrumUrl('blockstream.info:995')).toBe(true);
    });

    it('accepts bare hostname without port', () => {
      expect(validateElectrumUrl('electrum.example.com')).toBe(true);
    });

    it('accepts http:// URL', () => {
      expect(validateElectrumUrl('http://electrum.example.com')).toBe(true);
    });

    it('accepts https:// URL with port', () => {
      expect(validateElectrumUrl('https://electrum.example.com:50002')).toBe(true);
    });

    it('accepts http:// URL with path', () => {
      expect(validateElectrumUrl('http://electrum.example.com/electrum')).toBe(true);
    });

    it('accepts subdomain', () => {
      expect(validateElectrumUrl('node1.electrum.example.org')).toBe(true);
    });

    it('accepts IP address with port', () => {
      expect(validateElectrumUrl('192.168.1.100:50001')).toBe(true);
    });

    it('accepts URL with leading/trailing whitespace (trimmed internally)', () => {
      expect(validateElectrumUrl('  blockstream.info:700  ')).toBe(true);
    });

    it('accepts two-letter TLD', () => {
      expect(validateElectrumUrl('electrum.example.de')).toBe(true);
    });

    it('accepts onion address', () => {
      expect(
        validateElectrumUrl('explorerzydxu5ecjrkwceayqybizmpjjznk5izmitf2modhcusuqlid.onion:143'),
      ).toBe(true);
    });
  });

  describe('invalid URLs', () => {
    it('rejects empty string', () => {
      expect(validateElectrumUrl('')).toBe(false);
    });

    it('rejects whitespace-only string', () => {
      expect(validateElectrumUrl('   ')).toBe(false);
    });

    it('rejects ssl:// prefix', () => {
      expect(validateElectrumUrl('ssl://electrum.example.com:50002')).toBe(false);
    });

    it('rejects tcp:// prefix', () => {
      expect(validateElectrumUrl('tcp://electrum.example.com:50001')).toBe(false);
    });

    it('rejects bare hostname with no TLD', () => {
      expect(validateElectrumUrl('localhost')).toBe(false);
    });

    it('accepts repro URLs from QA matrix', () => {
      expect(validateElectrumUrl('electrum.blockstream.info:50002')).toBe(true);
      expect(validateElectrumUrl('electrum.zzz.invalid.com:50002')).toBe(true);
      expect(validateElectrumUrl('electrum.bitaroo.net:50002')).toBe(true);
    });

    it('rejects bare port only', () => {
      expect(validateElectrumUrl(':50001')).toBe(false);
    });
  });

  describe('ELECTRUM_URL_REGEX direct usage', () => {
    it('exports a working regex', () => {
      expect(ELECTRUM_URL_REGEX.test('blockstream.info:700')).toBe(true);
      expect(ELECTRUM_URL_REGEX.test('ssl://bad.example.com')).toBe(false);
    });
  });
});
