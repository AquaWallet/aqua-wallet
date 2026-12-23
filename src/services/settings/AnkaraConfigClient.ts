import { AnkaraHttpClient } from '../ankara/AnkaraHttpClient';
import type { RemoteSetupConfig } from './remoteConfig.types';

const LOG_TAG = 'AnkaraConfigClient';

export interface SetupQuery {
  build?: string;
  os?: string;
  region?: string;
}

export class AnkaraConfigClient extends AnkaraHttpClient {
  constructor() {
    super(LOG_TAG);
  }

  /**
   * Ankara needs the build and OS to hide marketplace tiles from a build under store review.
   * `region` picks the region whose tiles and flags come back; with none, the base ones do.
   */
  async getSetup(query: SetupQuery = {}): Promise<RemoteSetupConfig> {
    return this.request<RemoteSetupConfig>('GET', '/api/v1/config/setup/', { query: { ...query } });
  }
}

let instance: AnkaraConfigClient | null = null;

export function getAnkaraConfigClient(): AnkaraConfigClient {
  if (!instance) {
    instance = new AnkaraConfigClient();
  }
  return instance;
}
