import { AnkaraHttpClient } from '../ankara/AnkaraHttpClient';
import type { RemoteSetupConfig } from './remoteConfig.types';

const LOG_TAG = 'AnkaraConfigClient';

export class AnkaraConfigClient extends AnkaraHttpClient {
  constructor() {
    super(LOG_TAG);
  }

  async getSetup(buildNumber?: string): Promise<RemoteSetupConfig> {
    return this.request<RemoteSetupConfig>('GET', '/api/v1/config/setup/', {
      query: buildNumber !== undefined ? { build: buildNumber } : undefined,
    });
  }
}

let instance: AnkaraConfigClient | null = null;

export function getAnkaraConfigClient(): AnkaraConfigClient {
  if (!instance) {
    instance = new AnkaraConfigClient();
  }
  return instance;
}
