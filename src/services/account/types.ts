// ============================================
// API REQUEST TYPES
// ============================================

/** The only languages Ankara will send OTP email in — a subset of the app's own language list. */
export const ANKARA_LANGUAGES = ['en', 'es', 'pt', 'bg', 'nl'] as const;

export type AnkaraLanguage = (typeof ANKARA_LANGUAGES)[number];

export interface LoginRequest {
  email: string;
  language?: AnkaraLanguage;
}

export interface VerifyRequest {
  email: string;
  otp_code: string;
}

export interface RefreshTokenRequest {
  refresh: string;
}

// ============================================
// API RESPONSE TYPES
// ============================================

export interface MessageResponse {
  message: string;
}

export interface AuthTokenResponse {
  access: string;
  refresh: string;
}

export interface AccessTokenResponse {
  access: string;
}

export interface MoonCardStatsResponse {
  cards_count?: number;
  cards_today?: number;
  cards_this_month?: number;
}

export interface ProfileResponse {
  id: string;
  email: string;
  moon_stats?: MoonCardStatsResponse;
  last_login?: string | null;
  is_superuser: boolean;
  is_staff: boolean;
  is_active: boolean;
  date_joined: string;
  groups: number[];
  user_permissions: number[];
  ln_username?: string;
  ln_address_toggled?: boolean;
  ln_address_gift_opened?: boolean;
  fingerprint?: string;
  /** Omitted by API when zero; defaults to 0 on persist. */
  new_addresses_needed?: number;
}

// ============================================
// AUTH STATE
// ============================================

export type Jan3AuthState =
  | { status: 'authenticated'; profile: ProfileResponse }
  | { status: 'pendingOtpVerification' }
  | { status: 'pendingWalletRebind' }
  | { status: 'unauthenticated' };

export function isAuthenticated(
  state: Jan3AuthState,
): state is { status: 'authenticated'; profile: ProfileResponse } {
  return state.status === 'authenticated';
}

export function isPendingOtp(state: Jan3AuthState): state is { status: 'pendingOtpVerification' } {
  return state.status === 'pendingOtpVerification';
}

/** Type guard: is wallet rebind confirmation pending after fingerprint mismatch? */
export function isPendingWalletRebind(
  state: Jan3AuthState,
): state is { status: 'pendingWalletRebind' } {
  return state.status === 'pendingWalletRebind';
}

// ============================================
// SERVICE STATE
// ============================================

export interface AccountServiceState {
  authState: Jan3AuthState;
  isLoading: boolean;
  error: Error | null;
}

export interface AccountUpdate {
  walletId: string;
  state: AccountServiceState;
}

export interface ProfileChange {
  walletId: string;
  prev: ProfileResponse | undefined;
  next: ProfileResponse;
}

export const DEFAULT_ACCOUNT_STATE: AccountServiceState = {
  authState: { status: 'unauthenticated' },
  isLoading: false,
  error: null,
};
