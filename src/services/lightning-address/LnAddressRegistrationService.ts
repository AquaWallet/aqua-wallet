import { accountService } from '../account';
import { isAuthenticated } from '../account/types';
import { featureFlagsService } from '../settings/FeatureFlagsService';
import { walletService } from '../wallet/WalletService';
import { AssetId } from '../wallet/types';
import { logger } from '../../utils/logger';
import { Jan3LightningAddressesClient } from './Jan3LightningAddressesClient';
import { getAnkaraBaseUrl } from '../../config/urls';
import { ILnAddressRegistration } from './types';

const LOG_TAG = 'LnAddressRegistration';
const BOOT_ADDRESSES_COUNT = 5;

class LnAddressRegistrationService implements ILnAddressRegistration {
  private static instance: LnAddressRegistrationService;
  private inFlight = new Map<string, Promise<void>>();

  static getInstance(): LnAddressRegistrationService {
    if (!LnAddressRegistrationService.instance) {
      LnAddressRegistrationService.instance = new LnAddressRegistrationService();
    }
    return LnAddressRegistrationService.instance;
  }

  async activate(walletId: string): Promise<void> {
    await this.forceRegisterAddresses(walletId);
  }

  private async forceRegisterAddresses(walletId: string): Promise<void> {
    logger.info(
      LOG_TAG,
      `Force-registering addresses for wallet: ${walletId} → ${getAnkaraBaseUrl()}`,
    );
    const addresses = await this.generateLnAddresses(BOOT_ADDRESSES_COUNT);
    if (addresses.length === 0) {
      throw new Error('No addresses generated');
    }
    logger.info(LOG_TAG, `Generated ${addresses.length} addresses`);
    await accountService.withAuth(walletId, async token => {
      const client = new Jan3LightningAddressesClient(async () => token);
      await client.registerAddresses({ fingerprint: walletId, addresses }, true);
    });
    await accountService.refreshAfterRebind(walletId);
    const state = accountService.getState(walletId);
    const profile = state.authState.status === 'authenticated' ? state.authState.profile : null;
    logger.info(
      LOG_TAG,
      `Force-registration complete — toggled=${profile?.ln_address_toggled} giftOpened=${profile?.ln_address_gift_opened}`,
    );
  }

  async maybeRegister(walletId: string): Promise<void> {
    if (!walletId) {
      logger.debug(LOG_TAG, 'Skipped: empty walletId');
      return;
    }

    logger.info(LOG_TAG, `maybeRegister called for wallet: ${walletId}`);

    if (!featureFlagsService.isLnAddressEnabled()) {
      logger.info(LOG_TAG, 'Skipped: ln_address remote flag inactive');
      return;
    }

    const existing = this.inFlight.get(walletId);
    if (existing) {
      logger.debug(LOG_TAG, `Registration already in progress for wallet: ${walletId}, waiting...`);
      await existing;
      return;
    }

    const promise = this.performRegistration(walletId);
    this.inFlight.set(walletId, promise);
    try {
      await promise;
    } finally {
      this.inFlight.delete(walletId);
    }
  }

  private async performRegistration(walletId: string): Promise<void> {
    const state = accountService.getState(walletId);
    if (!isAuthenticated(state.authState)) {
      logger.info(LOG_TAG, 'Skipped: not authenticated');
      return;
    }

    const profile = state.authState.profile;
    if (!profile.ln_username) {
      logger.info(LOG_TAG, 'Skipped: ln_username empty');
      return;
    }

    const isBoundToOtherWallet = profile.fingerprint != null && profile.fingerprint !== walletId;
    if (isBoundToOtherWallet) {
      logger.info(LOG_TAG, 'Skipped: account bound to another wallet');
      return;
    }

    if (profile.ln_address_gift_opened === false) {
      logger.info(LOG_TAG, 'Skipped: gift not yet opened');
      return;
    }

    const count = profile.new_addresses_needed ?? 0;
    if (count <= 0) {
      logger.info(LOG_TAG, `Skipped: new_addresses_needed=${count}`);
      return;
    }

    logger.info(LOG_TAG, `Registering ${count} addresses for wallet: ${walletId}`);

    try {
      const addresses = await this.generateLnAddresses(count);
      if (addresses.length === 0) {
        logger.warn(LOG_TAG, 'No addresses generated');
        return;
      }

      await accountService.withAuth(walletId, async token => {
        const client = new Jan3LightningAddressesClient(async () => token);
        await client.registerAddresses({ fingerprint: walletId, addresses });
      });

      await accountService.refreshProfile(walletId);
      logger.info(LOG_TAG, 'Successfully registered addresses');
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to register addresses', error);
    }
  }

  private async generateLnAddresses(count: number): Promise<string[]> {
    const addresses: string[] = [];
    for (let i = 0; i < count; i++) {
      const result = await walletService.getReceiveAddress(AssetId.LBTC);
      if (result?.address) {
        addresses.push(result.address);
      }
    }
    return addresses;
  }
}

export const lnAddressRegistrationService = LnAddressRegistrationService.getInstance();
