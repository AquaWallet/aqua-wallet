import { logger } from './logger';

export type Observer<T> = (value: T) => void;

/** Public contract every observable service satisfies. */
export interface IObservable<T> {
  subscribe(observer: Observer<T>): () => void;
}

/**
 * Manages listener subscriptions for a single value stream.
 *
 * Instantiated as a private field by service classes (composition over inheritance).
 * Pass `initialValueProvider` to seed new subscribers immediately on subscribe.
 *
 * Uses `undefined` (not `null`) as the "no initial value" sentinel so that
 * services with `T = SomeType | null` can still notify with a null value.
 */
export class ObservableManager<T> {
  private listeners: Set<Observer<T>> = new Set();

  constructor(
    private readonly logTag: string,
    private readonly initialValueProvider?: () => T | undefined,
  ) {}

  subscribe(observer: Observer<T>): () => void {
    this.listeners.add(observer);
    const initial = this.initialValueProvider?.();
    if (initial !== undefined) observer(initial);
    return () => {
      this.listeners.delete(observer);
    };
  }

  notify(value: T): void {
    this.listeners.forEach(observer => {
      try {
        observer(value);
      } catch (error) {
        logger.error(this.logTag, 'Listener error:', error);
      }
    });
  }

  clearListeners(): void {
    this.listeners.clear();
  }
}
