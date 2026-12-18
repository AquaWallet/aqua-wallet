import type { StoredProfile } from '../storage';
import type { ProfileResponse } from './types';

export function toStoredProfile(profile: ProfileResponse): StoredProfile {
  return {
    ...profile,
    new_addresses_needed: profile.new_addresses_needed ?? 0,
  };
}
