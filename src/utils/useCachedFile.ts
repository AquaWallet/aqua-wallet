import { useState, useEffect } from 'react';
import type { FileCache } from './fileCache';

/**
 * Resolves a file-cache key to a local path.
 * Requests the key when missing and updates when the producer saves.
 * Returns null while the file is not ready.
 */
export function useCachedFile(cache: FileCache, key: string): string | null {
  const [path, setPath] = useState<string | null>(() =>
    cache.existsSync(key) ? cache.getPath(key) : null,
  );

  useEffect(() => {
    let mounted = true;

    if (cache.existsSync(key)) {
      setPath(cache.getPath(key));
    } else {
      setPath(null);
      cache.request(key);
    }

    cache.exists(key).then(exists => {
      if (!mounted) {
        return;
      }
      if (exists) {
        setPath(cache.getPath(key));
      } else {
        cache.request(key);
      }
    });

    const unsubscribe = cache.subscribe(savedKey => {
      if (savedKey === key && mounted) {
        setPath(cache.getPath(key));
      }
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [cache, key]);

  return path;
}
