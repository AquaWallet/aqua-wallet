/**
 * Reactivity primitives for the storage layer.
 *
 * `observe*` methods return a `Subscribable<T>`. nitro-sqlite has no native
 * reactive queries, so we drive reactivity ourselves: writes call
 * `tableChanges.notify(table)`, and `makeQuerySubscribable` re-runs its query
 * and re-emits whenever one of its tables changes.
 */

import { logger } from '../../utils/logger';
import type { WritableTableName } from './schema';

const LOG_TAG = 'DbEmitter';

export type SubscribableListener<T> = ((value: T) => void) | { next?: (value: T) => void };

export interface Subscribable<T> {
  subscribe(listener: SubscribableListener<T>): { unsubscribe(): void };
}

/**
 * Coarse, per-table change bus. A write to a table calls `notify(table)`, which
 * fires every listener registered for that table. Per-table granularity (vs
 * WatermelonDB's per-column) is a strict superset — it re-emits at least as
 * often — which is fine for this app's write volume.
 */
class TableChangeEmitter {
  private listeners = new Map<string, Set<() => void>>();

  on(table: WritableTableName, cb: () => void): () => void {
    let set = this.listeners.get(table);
    if (!set) {
      set = new Set();
      this.listeners.set(table, set);
    }
    set.add(cb);
    return () => {
      set?.delete(cb);
      // Guard the map cleanup by identity: a stale second call (after this Set
      // drained and the key was repopulated by newer subscribers) must not
      // delete the newer Set — that would silently detach its listeners.
      if (set && set.size === 0 && this.listeners.get(table) === set) {
        this.listeners.delete(table);
      }
    };
  }

  notify(table: WritableTableName): void {
    const set = this.listeners.get(table);
    if (!set) return;
    // Snapshot so a callback that subscribes/unsubscribes mid-fire is safe.
    for (const cb of [...set]) cb();
  }
}

export const tableChanges = new TableChangeEmitter();

/**
 * Build a `Subscribable<T>` whose listener is invoked once immediately (initial
 * emit) and again every time any of `tables` is written. `queryFn` is the async
 * query producing the emitted value.
 *
 * A "latest wins" run token guards against out-of-order emissions when rapid
 * `notify` bursts (e.g. swap status polling) overlap async queries, and a
 * `closed` flag prevents any emit after `unsubscribe`.
 */
export function makeQuerySubscribable<T>(
  tables: readonly WritableTableName[],
  queryFn: () => Promise<T>,
): Subscribable<T> {
  return {
    subscribe(listener) {
      const emit = typeof listener === 'function' ? listener : listener.next;
      let closed = false;
      let runToken = 0;

      const run = () => {
        const token = ++runToken;
        queryFn()
          .then(value => {
            if (closed || token !== runToken) return;
            emit?.(value);
          })
          .catch(error => {
            if (!closed) logger.error(LOG_TAG, 'Query subscription failed', error);
          });
      };

      const detachers = tables.map(table => tableChanges.on(table, run));
      run();

      return {
        unsubscribe() {
          closed = true;
          for (const detach of detachers) detach();
        },
      };
    },
  };
}
