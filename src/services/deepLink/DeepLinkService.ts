/**
 * Deep Link Service
 *
 * Handles incoming URIs from other apps / the OS:
 *   bitcoin:..., liquidnetwork:..., lightning:..., aqua://...
 *
 * Parses the URI through processDeepLinkUrl() and pushes SendAssetScreen
 * with a pre-filled address. Holds the last incoming result as `pendingResult`
 * until four readiness gates are all true:
 *   1. navigation is ready,
 *   2. an active wallet exists,
 *   3. the navigator has reached Routes.HOME at least once in this session
 *      - this gate prevents a deep link from bypassing the locked-wallet flow,
 *   4. the auto-lock is not covering the app - a link that arrives while locked opens only
 *      after the user unlocks.
 *
 * The backup reminder is past the auth gate, so it counts as HOME and a link replaces it.
 *
 * Follows the singleton + React-independent pattern (see appService).
 */

import { Linking } from 'react-native';
import type { EmitterSubscription } from 'react-native';
import { StackActions } from '@react-navigation/native';
import { navigationRef, Routes } from '../../navigation';
import { appService } from '../appService';
import { appLockState } from '../pin/appLockState';
import { backupReminderService } from '../backup/BackupReminderService';
import { logger, urlOriginForLog } from '../../utils/logger';
import { processDeepLinkUrl } from './processDeepLinkUrl';
import type { DeepLinkResult } from './processDeepLinkUrl';

const LOG_TAG = 'DeepLinkService';

class DeepLinkService {
  private pendingResult: DeepLinkResult | null = null;
  private reachedHomeOnce = false;
  private initialized = false;
  private cycleToken: symbol | null = null;

  private unsubAppService: (() => void) | null = null;
  private unsubAppLock: (() => void) | null = null;
  private unsubNav: (() => void) | null = null;
  private linkingSub: EmitterSubscription | null = null;

  init(): void {
    if (this.initialized) {
      logger.warn(LOG_TAG, 'init() called twice, ignoring');
      return;
    }
    this.initialized = true;
    const cycleToken = Symbol('deep-link-cycle');
    this.cycleToken = cycleToken;
    logger.log(LOG_TAG, 'Initializing');

    this.linkingSub = Linking.addEventListener('url', this.onLinkingEvent);

    const initialUrlCheck = Linking.getInitialURL()
      .then(url => {
        if (this.cycleToken !== cycleToken) return;
        if (url) {
          logger.log(LOG_TAG, `Initial URL: ${urlOriginForLog(url)}`);
          this.handleUrl(url);
        }
      })
      .catch(error => {
        logger.error(LOG_TAG, 'getInitialURL failed', error);
      });
    backupReminderService.setLaunchLinkCheck(initialUrlCheck);

    this.unsubAppService = appService.subscribe(() => this.tryDispatch());
    this.unsubAppLock = appLockState.subscribe(() => this.tryDispatch());

    // navigationRef.addListener works once the container is attached. If called
    // before mount, the ref throws - guard via isReady().
    if (navigationRef.isReady()) {
      this.attachNavListener();
    } else {
      const attach = () => {
        if (navigationRef.isReady()) {
          this.attachNavListener();
        } else {
          setTimeout(attach, 50);
        }
      };
      attach();
    }
  }

  dispose(): void {
    if (!this.initialized) return;
    this.linkingSub?.remove();
    this.linkingSub = null;
    this.unsubAppService?.();
    this.unsubAppService = null;
    this.unsubAppLock?.();
    this.unsubAppLock = null;
    this.unsubNav?.();
    this.unsubNav = null;
    this.pendingResult = null;
    this.reachedHomeOnce = false;
    this.cycleToken = null;
    this.initialized = false;
    logger.log(LOG_TAG, 'Disposed');
  }

  private attachNavListener(): void {
    // Initial check: NavigationContainer may already be on HOME by the time we
    // attach (e.g. on wallet-configured warm starts).
    this.checkCurrentRouteForHome();

    this.unsubNav = navigationRef.addListener('state', () => {
      this.checkCurrentRouteForHome();
    });
  }

  private checkCurrentRouteForHome(): void {
    if (this.reachedHomeOnce) return;
    if (!navigationRef.isReady()) return;
    const current = navigationRef.getCurrentRoute();
    if (current?.name === Routes.HOME || current?.name === Routes.WALLET_BACKUP) {
      this.reachedHomeOnce = true;
      logger.log(LOG_TAG, 'Navigator reached HOME - deep links unlocked');
      this.tryDispatch();
    }
  }

  private onLinkingEvent = (event: { url: string }): void => {
    logger.log(LOG_TAG, `URL event: ${urlOriginForLog(event.url)}`);
    this.handleUrl(event.url);
  };

  private handleUrl(url: string): void {
    const result = processDeepLinkUrl(url);
    if (!result) {
      logger.log(LOG_TAG, 'URL did not match any known scheme, ignoring');
      return;
    }
    backupReminderService.onPaymentLinkOpened();
    this.pendingResult = result;
    this.tryDispatch();
  }

  private tryDispatch(): void {
    if (!this.pendingResult) return;
    if (!navigationRef.isReady()) return;
    if (!appService.getCurrentWallet()) {
      // No wallet - per product decision, we ignore deep links on Welcome /
      // onboarding. The URL stays in `pendingResult` until either the wallet
      // is created (and user reaches HOME) or the process exits.
      return;
    }
    if (!this.reachedHomeOnce) return;
    if (appLockState.isLocked()) return;

    const { assetId, payload, assetAutoDetected } = this.pendingResult;
    this.pendingResult = null;

    logger.log(LOG_TAG, `Dispatching: assetId=${assetId}`);
    // StackActions.push creates a fresh SendAssetScreen instance so that a
    // deep link arriving mid-send does not leave the user in a stale
    // SendFlowStep with a new address silently merged in.
    const params = { assetId, address: payload, assetAutoDetected };
    navigationRef.dispatch(
      navigationRef.getCurrentRoute()?.name === Routes.WALLET_BACKUP
        ? StackActions.replace(Routes.SEND_ASSET, params)
        : StackActions.push(Routes.SEND_ASSET, params),
    );
  }
}

export const deepLinkService = new DeepLinkService();
