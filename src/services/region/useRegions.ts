import { useState, useEffect, useMemo } from 'react';
import { regionService } from './RegionService';
import { Region } from './types';
import { subscribeAnkaraEnvironment } from '../../config/ankaraConfig';
import { logger } from '../../utils/logger';

const LOG_TAG = 'useRegions';

interface UseRegionsResult {
  regions: Region[];
  /** ISO codes for flag caching */
  isoCodes: string[];
  isLoading: boolean;
}

export function useRegions(): UseRegionsResult {
  // Initialize from cache if available (avoids loading flicker on subsequent calls)
  const initialRegions = regionService.getCachedRegions();
  const [regions, setRegions] = useState<Region[]>(initialRegions || []);
  const [isLoading, setIsLoading] = useState(!initialRegions);

  useEffect(() => {
    let isMounted = true;
    const load = () => {
      logger.log(LOG_TAG, 'Loading regions...');
      regionService.getRegions().then(data => {
        if (!isMounted) return;
        setRegions(data);
        setIsLoading(false);
        logger.log(LOG_TAG, `Loaded ${data.length} regions`);
      });
    };

    if (!initialRegions) load();
    // The app starts on prod and applies the saved environment after the first request.
    const unsubscribe = subscribeAnkaraEnvironment(load);
    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, []);

  const isoCodes = useMemo(() => regions.map(r => r.iso), [regions]);

  return {
    regions,
    isoCodes,
    isLoading,
  };
}
