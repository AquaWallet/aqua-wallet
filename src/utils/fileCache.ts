import RNFS from 'react-native-fs';
import { ObservableManager } from './observable';
import type { Observer } from './observable';

export interface FileCacheOptions {
  /** Subdirectory under CachesDirectoryPath (e.g. 'flags') */
  dirName: string;
  /** File extension without dot. Defaults to 'png'. */
  extension?: string;
  logTag?: string;
}

export interface FileCache {
  getPath: (key: string) => string;
  existsSync: (key: string) => boolean;
  exists: (key: string) => Promise<boolean>;
  save: (key: string, tempPath: string) => Promise<void>;
  subscribe: (observer: Observer<string>) => () => void;
  /** Ask producers to generate this key next (priority queue). */
  request: (key: string) => void;
  takePriority: () => string | undefined;
  subscribePriority: (observer: Observer<void>) => () => void;
}

/**
 * File-backed cache with in-memory readiness, save notifications, and a
 * priority request queue for consumers that produce files asynchronously
 * (e.g. SVG → PNG capture).
 */
export function createFileCache({
  dirName,
  extension = 'png',
  logTag = 'FileCache',
}: FileCacheOptions): FileCache {
  const cacheDir = `${RNFS.CachesDirectoryPath}/${dirName}`;
  const readyKeys = new Set<string>();
  const savedObservable = new ObservableManager<string>(logTag);
  const requestObservable = new ObservableManager<void>(`${logTag}:request`);
  const priorityQueue: string[] = [];
  const priorityQueued = new Set<string>();

  const getPath = (key: string) => `${cacheDir}/${key}.${extension}`;

  return {
    getPath,

    existsSync: (key: string): boolean => readyKeys.has(key),

    exists: async (key: string): Promise<boolean> => {
      if (readyKeys.has(key)) {
        return true;
      }
      const exists = await RNFS.exists(getPath(key));
      if (exists) {
        readyKeys.add(key);
      }
      return exists;
    },

    save: async (key: string, tempPath: string): Promise<void> => {
      if (!(await RNFS.exists(cacheDir))) {
        await RNFS.mkdir(cacheDir);
      }
      await RNFS.moveFile(tempPath, getPath(key));
      readyKeys.add(key);
      priorityQueued.delete(key);
      savedObservable.notify(key);
    },

    subscribe: (observer: Observer<string>): (() => void) => savedObservable.subscribe(observer),

    request: (key: string): void => {
      if (readyKeys.has(key) || priorityQueued.has(key)) {
        return;
      }
      priorityQueued.add(key);
      priorityQueue.push(key);
      requestObservable.notify();
    },

    takePriority: (): string | undefined => {
      while (priorityQueue.length > 0) {
        const key = priorityQueue.shift();
        if (!key) {
          return undefined;
        }
        priorityQueued.delete(key);
        if (!readyKeys.has(key)) {
          return key;
        }
      }
      return undefined;
    },

    subscribePriority: (observer: Observer<void>): (() => void) =>
      requestObservable.subscribe(observer),
  };
}
