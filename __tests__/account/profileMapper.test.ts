/**
 * profileMapper Tests
 *
 * toStoredProfile() is a pure function with one non-obvious rule:
 * the Ankara API omits new_addresses_needed when it is zero, so the mapper
 * must default it to 0. A regression here would silently break address
 * registration (the count > 0 guard in LnAddressRegistrationService).
 */

import { toStoredProfile } from '../../src/services/account/profileMapper';
import type { ProfileResponse } from '../../src/services/account/types';

function makeProfile(overrides: Partial<ProfileResponse> = {}): ProfileResponse {
  return {
    id: 'user-1',
    email: 'test@jan3.com',
    is_superuser: false,
    is_staff: false,
    is_active: true,
    date_joined: '2024-01-01T00:00:00Z',
    groups: [],
    user_permissions: [],
    ...overrides,
  };
}

describe('toStoredProfile', () => {
  describe('new_addresses_needed normalization', () => {
    it('should default new_addresses_needed to 0 when omitted by API', () => {
      const profile = makeProfile();
      // Confirm the field is truly absent (not just undefined via spread)
      expect('new_addresses_needed' in profile).toBe(false);

      const stored = toStoredProfile(profile);

      expect(stored.new_addresses_needed).toBe(0);
    });

    it('should preserve new_addresses_needed when API returns a positive count', () => {
      const stored = toStoredProfile(makeProfile({ new_addresses_needed: 3 }));

      expect(stored.new_addresses_needed).toBe(3);
    });

    it('should preserve new_addresses_needed when API explicitly returns 0', () => {
      const stored = toStoredProfile(makeProfile({ new_addresses_needed: 0 }));

      expect(stored.new_addresses_needed).toBe(0);
    });
  });

  describe('field pass-through', () => {
    it('should copy all scalar profile fields to the stored shape', () => {
      const profile = makeProfile({
        id: 'abc-123',
        email: 'satoshi@jan3.com',
        ln_username: 'satoshi',
        fingerprint: 'deadbeef',
        is_superuser: true,
        is_staff: true,
        is_active: false,
        date_joined: '2009-01-03T00:00:00Z',
        groups: [1, 2],
        user_permissions: [42],
      });

      const stored = toStoredProfile(profile);

      expect(stored.id).toBe('abc-123');
      expect(stored.email).toBe('satoshi@jan3.com');
      expect(stored.ln_username).toBe('satoshi');
      expect(stored.fingerprint).toBe('deadbeef');
      expect(stored.is_superuser).toBe(true);
      expect(stored.is_staff).toBe(true);
      expect(stored.is_active).toBe(false);
      expect(stored.date_joined).toBe('2009-01-03T00:00:00Z');
      expect(stored.groups).toEqual([1, 2]);
      expect(stored.user_permissions).toEqual([42]);
    });

    it('should carry optional fields through when present', () => {
      const profile = makeProfile({
        last_login: '2024-06-01T12:00:00Z',
        moon_stats: { cards_count: 5, cards_today: 1, cards_this_month: 3 },
      });

      const stored = toStoredProfile(profile);

      expect(stored.last_login).toBe('2024-06-01T12:00:00Z');
      expect(stored.moon_stats).toEqual({ cards_count: 5, cards_today: 1, cards_this_month: 3 });
    });
  });
});
