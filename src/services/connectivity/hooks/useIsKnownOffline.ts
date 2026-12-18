import { useEffect, useState } from 'react';
import { connectivityService } from '../ConnectivityService';

export function useIsKnownOffline(): boolean {
  const [isOffline, setIsOffline] = useState(() => connectivityService.isKnownOffline());

  useEffect(() => {
    const update = () => setIsOffline(connectivityService.isKnownOffline());
    update();
    // Both events: NetInfo's first report flips nothing when it says offline, so only
    // networkStateChanged carries it; that event fires before the verdict updates, so the flips
    // themselves need connectivityChanged.
    connectivityService.on('networkStateChanged', update);
    connectivityService.on('connectivityChanged', update);
    return () => {
      connectivityService.off('networkStateChanged', update);
      connectivityService.off('connectivityChanged', update);
    };
  }, []);

  return isOffline;
}
