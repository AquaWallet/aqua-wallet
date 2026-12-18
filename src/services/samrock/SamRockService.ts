import { logger } from '../../utils/logger';
import { appService } from '../appService';
import { connectivityService } from '../connectivity/ConnectivityService';
import { NetworkUnavailableError } from '../errors/NetworkUnavailableError';
import type { NetworkService } from '../network/NetworkService';
import { selectCanonicalSubaccount, type WatchOnlyNetwork } from '../wallet/canonicalSubaccount';
import { SamRockError } from './samRockErrors';
import type { SamRockRail, SamRockRequest } from './samRockLink';
import {
  assertDescriptorsBelongTo,
  buildSamRockPayload,
  type SamRockDescriptors,
} from './samRockPayload';
import { submitSamRock, type SamRockOutcome } from './samRockSubmit';

const LOG_TAG = 'SamRockService';

export class SamRockService {
  /** True only when `walletId` is the app's current wallet and both GDK sessions are logged in. */
  isConnectedTo(walletId: string): boolean {
    return (
      appService.getCurrentWallet()?.id === walletId &&
      appService.getBitcoinNetwork()?.isLoggedIn() === true &&
      appService.getLiquidNetwork()?.isLoggedIn() === true
    );
  }

  async markCreatedForSamRock(walletId: string): Promise<void> {
    await appService.markWalletCreatedFor(walletId, 'samrock');
  }

  async completeSetup(request: SamRockRequest, walletId: string): Promise<SamRockOutcome> {
    logger.info(LOG_TAG, `Setup started, rails: ${request.rails.join(',')}`);

    if (!this.isConnectedTo(walletId)) {
      logger.warn(LOG_TAG, 'Target wallet is not the connected wallet');
      throw new SamRockError('missingWalletData', 'wallet not connected');
    }

    const descriptors = await this.readDescriptors(request.rails);
    assertDescriptorsBelongTo(walletId, descriptors);
    const payload = buildSamRockPayload(descriptors, request.rails);

    let outcome: SamRockOutcome;
    try {
      outcome = await submitSamRock(request, payload);
    } catch (error) {
      const reason = error instanceof SamRockError ? error.reason : 'unexpected';
      logger.warn(LOG_TAG, `Setup failed: ${reason}`);
      if (reason === 'ambiguous') {
        // With no connectivity the request never left the device: nothing to record, and the
        // user gets "no internet" instead of "the setup may already be complete".
        if (!connectivityService.getIsConnected()) {
          logger.warn(LOG_TAG, 'Device is offline: the request never left');
          throw new NetworkUnavailableError('SamRock: device is offline');
        }
        // The server may have committed rails before the answer was lost, so the store may
        // already pay into this wallet.
        await this.persistLink(walletId, request.host, request.rails);
      }
      throw error;
    }

    logger.info(LOG_TAG, `Setup finished: ${outcome.kind}`);
    await this.persistLink(
      walletId,
      request.host,
      outcome.kind === 'success' ? outcome.rails : outcome.succeeded,
    );
    return outcome;
  }

  private async readDescriptors(rails: readonly SamRockRail[]): Promise<SamRockDescriptors> {
    const needsBitcoin = rails.includes('btc');
    const needsLiquid = rails.includes('lbtc') || rails.includes('btcln');
    const [btc, lbtc] = await Promise.all([
      needsBitcoin ? this.readDescriptor('bitcoin', appService.getBitcoinNetwork()) : undefined,
      needsLiquid ? this.readDescriptor('liquid', appService.getLiquidNetwork()) : undefined,
    ]);
    return { btc, lbtc };
  }

  // getSubaccounts answers [] for "no session", "GDK error" and "empty" alike, so [] is a
  // failure here and never a reason to send fewer rails.
  private async readDescriptor(
    network: WatchOnlyNetwork,
    service: NetworkService | null,
  ): Promise<string> {
    const subaccounts = service ? await service.getSubaccounts() : [];
    const descriptor = selectCanonicalSubaccount(network, subaccounts)?.core_descriptors?.[0];
    if (!descriptor) {
      logger.warn(
        LOG_TAG,
        `No canonical ${network} descriptor in ${subaccounts.length} subaccount(s)`,
      );
      throw new SamRockError('missingWalletData', `${network} descriptor unavailable`);
    }
    return descriptor;
  }

  private async persistLink(
    walletId: string,
    host: string,
    rails: readonly SamRockRail[],
  ): Promise<void> {
    try {
      await appService.addWalletSamRockLink(walletId, {
        host,
        rails: [...rails],
        linkedAt: new Date().toISOString(),
      });
    } catch (error) {
      // The server has already answered: a storage failure must not turn that into a failed setup.
      const name = error instanceof Error ? error.name : 'unknown';
      logger.error(LOG_TAG, `Could not save the link record: ${name}`);
    }
  }
}

export const samRockService = new SamRockService();
