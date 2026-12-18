import { connectivityService } from '../connectivity/ConnectivityService';
import type { ErrorLocalizationContext } from './LocalizableError';

/** Sampled when the error is created, so reconnecting before it is shown doesn't change why it failed. */
export function sampleDeviceOffline(): boolean {
  return connectivityService.isKnownOffline();
}

/**
 * A transport failure only says the request didn't arrive; the connectivity service is what
 * says the device itself was offline. Without that, the headline stays generic.
 */
export function connectionAwareHeadline(
  { t }: ErrorLocalizationContext,
  deviceOffline: boolean,
): string {
  return deviceOffline ? t('errorNoInternetConnection') : t('somethingWentWrongPeriod');
}
