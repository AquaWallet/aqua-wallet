import { databaseService } from '../../src/services/database';
import { appSettingsService } from '../../src/services/settings/AppSettingsService';
import { walletSettingsService } from '../../src/services/settings/WalletSettingsService';
import { logger } from '../../src/utils/logger';

export function withRealDatabase(): void {
  beforeAll(async () => {
    await databaseService.initialize();
  });

  beforeEach(async () => {
    await databaseService.recreateDatabase();
    appSettingsService.clearCache();
    walletSettingsService.clearCache();
  });
}

// Every way a log call would print key bytes: as hex, interpolated into text, or as a logged object.
export function secretEncodings(bytes: Uint8Array): string[] {
  return [Buffer.from(bytes).toString('hex'), String(bytes), JSON.stringify(bytes)];
}

// The history is the text the Advanced Settings log export shares, so a leak there is the leak.
export function expectNoSecretsLogged(secrets: string[]): void {
  const lines = logger.getEntries().map(entry => `[${entry.context}] ${entry.message}`);
  expect(lines.filter(line => secrets.some(secret => line.includes(secret)))).toEqual([]);
}
