import { isNoviuzVerificationUrl } from '../../src/services/depix/verificationUrl';

describe('isNoviuzVerificationUrl', () => {
  it('accepts the Noviuz KYC host over https', () => {
    expect(isNoviuzVerificationUrl('https://kyc.noviuz.com/s/abc')).toBe(true);
    expect(isNoviuzVerificationUrl('https://KYC.noviuz.com/s/abc')).toBe(true);
  });

  it('accepts the Ankara local mock host only in dev', () => {
    expect(isNoviuzVerificationUrl('https://example.com/aqua-eulen-kyc')).toBe(__DEV__);
  });

  it('rejects a different host, a non-https scheme, and embedded credentials', () => {
    expect(isNoviuzVerificationUrl('https://evil.example/s/abc')).toBe(false);
    expect(isNoviuzVerificationUrl('https://kyc.noviuz.com.evil/s/abc')).toBe(false);
    expect(isNoviuzVerificationUrl('http://kyc.noviuz.com/s/abc')).toBe(false);
    expect(isNoviuzVerificationUrl('https://user:pass@kyc.noviuz.com/s/abc')).toBe(false);
    expect(isNoviuzVerificationUrl('https://evil.example/a@kyc.noviuz.com')).toBe(false);
    expect(isNoviuzVerificationUrl('https://kyc.noviuz.com/a@b')).toBe(true);
    expect(isNoviuzVerificationUrl('https://kyc.noviuz.com/s?x=@')).toBe(true);
    expect(isNoviuzVerificationUrl('not a url')).toBe(false);
  });
});
