import { setCustomRequestHeader } from '../../src/config/ankaraConfig';
import { getLnSwapReferralId } from '../../src/services/swap/lightning/LnSwapConfig';

afterEach(() => {
  setCustomRequestHeader(null);
});

describe('getLnSwapReferralId', () => {
  it('is the AQUA referral id by default', () => {
    expect(getLnSwapReferralId()).toBe('AQUA');
  });

  it('carries the custom request header value instead while one is set', () => {
    setCustomRequestHeader('fail-my-swap-please-123');
    expect(getLnSwapReferralId()).toBe('fail-my-swap-please-123');

    setCustomRequestHeader('');
    expect(getLnSwapReferralId()).toBe('AQUA');
  });
});
