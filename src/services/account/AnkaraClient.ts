import { AnkaraHttpClient } from '../ankara/AnkaraHttpClient';
import type {
  LoginRequest,
  VerifyRequest,
  RefreshTokenRequest,
  MessageResponse,
  AuthTokenResponse,
  AccessTokenResponse,
  ProfileResponse,
} from './types';

const LOG_TAG = 'AnkaraClient';

export class AnkaraClient extends AnkaraHttpClient {
  constructor() {
    super(LOG_TAG);
  }

  /** POST /api/v1/auth/login/ */
  async login(req: LoginRequest): Promise<MessageResponse> {
    return this.request<MessageResponse>('POST', '/api/v1/auth/login/', { body: req });
  }

  /**
   * Verify OTP and get auth tokens.
   * POST /api/v1/auth/verify/
   */
  async verify(req: VerifyRequest): Promise<AuthTokenResponse> {
    return this.request<AuthTokenResponse>('POST', '/api/v1/auth/verify/', { body: req });
  }

  /**
   * Fetch the authenticated user's profile.
   * GET /api/v1/auth/user/
   */
  async getUser(accessToken: string): Promise<ProfileResponse> {
    return this.request<ProfileResponse>('GET', '/api/v1/auth/user/', { token: accessToken });
  }

  /**
   * Refresh the access token using the refresh token.
   * POST /api/v1/auth/refresh/
   */
  async refreshToken(req: RefreshTokenRequest): Promise<AccessTokenResponse> {
    return this.request<AccessTokenResponse>('POST', '/api/v1/auth/refresh/', { body: req });
  }
}

let instance: AnkaraClient | null = null;

export function getAnkaraClient(): AnkaraClient {
  if (!instance) {
    instance = new AnkaraClient();
  }
  return instance;
}
