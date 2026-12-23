import {
  getDepositStatusLabel,
  isDepositCredited,
  isDepositFailed,
  isDepositPendingProviderAction,
  isDepositTerminalForPolling,
  shouldPollDepositStatus,
  type EulenDepositStatus,
} from '../../src/services/depix/types';

describe('deposit status', () => {
  it('credits only depix_sent', () => {
    const statuses: EulenDepositStatus[] = [
      'pending',
      'approved',
      'under_review',
      'under_bank_review',
      'depix_sent',
      'refunded',
    ];
    expect(statuses.filter(isDepositCredited)).toEqual(['depix_sent']);
  });

  it('keeps polling until a terminal state, and stops the fast loop once DePix is sent', () => {
    expect(shouldPollDepositStatus('approved')).toBe(true);
    expect(shouldPollDepositStatus('pending')).toBe(true);
    expect(shouldPollDepositStatus('unknown')).toBe(true);
    expect(shouldPollDepositStatus('depix_sent')).toBe(false);
    expect(isDepositTerminalForPolling('depix_sent')).toBe(false);
    expect(shouldPollDepositStatus('refunded')).toBe(false);
    expect(isDepositTerminalForPolling('refunded')).toBe(true);
    expect(isDepositTerminalForPolling('not_found')).toBe(true);
  });

  it('treats a credited deposit that was refunded as failed', () => {
    expect(isDepositFailed('refunded')).toBe(true);
    expect(isDepositFailed('depix_sent')).toBe(false);
    expect(isDepositCredited('refunded')).toBe(false);
  });

  it('does not treat an accepted PIX as something the user still has to pay', () => {
    expect(isDepositPendingProviderAction('approved')).toBe(true);
    expect(isDepositPendingProviderAction('pending')).toBe(false);
  });

  it('labels an accepted PIX as not yet completed', () => {
    expect(getDepositStatusLabel('approved')).toBe('PIX accepted');
    expect(getDepositStatusLabel('depix_sent')).toBe('Completed');
  });
});
