import { useCallback } from 'react';
import { Linking } from 'react-native';
import { logger, urlOriginForLog } from '../utils/logger';

const LOG_TAG = 'LaunchUrl';

export function useLaunchUrl(url: string | null | undefined): () => void {
  return useCallback(() => {
    if (!url) return;
    const origin = urlOriginForLog(url);
    logger.log(LOG_TAG, `Opening: ${origin}`);
    Linking.openURL(url).catch(() => logger.error(LOG_TAG, `Failed to open: ${origin}`));
  }, [url]);
}
