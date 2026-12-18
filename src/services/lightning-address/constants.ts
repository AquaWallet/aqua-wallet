import { Platform } from 'react-native';

// Changing the username is a paid in-app digital purchase outside In-App Purchase, which App Store
// Guideline 3.1.1 forbids — so iOS hides the edit flow entirely, with no external-checkout pointer.
export const IS_LN_ADDRESS_EDIT_AVAILABLE = Platform.OS !== 'ios';
