import { ObservableManager } from '../../src/utils/observable';
import type { Observer } from '../../src/utils/observable';

function makePlain() {
  const mgr = new ObservableManager<number>('Test');
  return {
    subscribe: (o: Observer<number>) => mgr.subscribe(o),
    emit: (v: number) => mgr.notify(v),
    wipe: () => mgr.clearListeners(),
  };
}

function makeSeeded(seed?: string) {
  const mgr = new ObservableManager<string>('Seeded', () => seed);
  return {
    subscribe: (o: Observer<string>) => mgr.subscribe(o),
    emit: (v: string) => mgr.notify(v),
  };
}

describe('ObservableManager', () => {
  describe('subscribe / notify', () => {
    it('calls the listener when notify is called', () => {
      const obs = makePlain();
      const fn = jest.fn();
      obs.subscribe(fn);
      obs.emit(42);
      expect(fn).toHaveBeenCalledWith(42);
    });

    it('calls every subscriber with the same value', () => {
      const obs = makePlain();
      const fn1 = jest.fn();
      const fn2 = jest.fn();
      obs.subscribe(fn1);
      obs.subscribe(fn2);
      obs.emit(7);
      expect(fn1).toHaveBeenCalledWith(7);
      expect(fn2).toHaveBeenCalledWith(7);
    });

    it('does not call a listener after it unsubscribes', () => {
      const obs = makePlain();
      const fn = jest.fn();
      const unsub = obs.subscribe(fn);
      unsub();
      obs.emit(1);
      expect(fn).not.toHaveBeenCalled();
    });

    it('only unsubscribes the specific listener, leaving others intact', () => {
      const obs = makePlain();
      const fn1 = jest.fn();
      const fn2 = jest.fn();
      const unsub1 = obs.subscribe(fn1);
      obs.subscribe(fn2);
      unsub1();
      obs.emit(5);
      expect(fn1).not.toHaveBeenCalled();
      expect(fn2).toHaveBeenCalledWith(5);
    });

    it('a throwing listener does not prevent subsequent listeners from being called', () => {
      const obs = makePlain();
      const throwing = jest.fn(() => {
        throw new Error('boom');
      });
      const safe = jest.fn();
      obs.subscribe(throwing);
      obs.subscribe(safe);
      expect(() => obs.emit(1)).not.toThrow();
      expect(safe).toHaveBeenCalledWith(1);
    });
  });

  describe('initialValueProvider (seeding)', () => {
    it('seeds the subscriber immediately when initialValueProvider returns a value', () => {
      const obs = makeSeeded('hello');
      const fn = jest.fn();
      obs.subscribe(fn);
      expect(fn).toHaveBeenCalledWith('hello');
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('does not seed when initialValueProvider returns undefined', () => {
      const obs = makeSeeded();
      const fn = jest.fn();
      obs.subscribe(fn);
      expect(fn).not.toHaveBeenCalled();
    });

    it('seeds with null when T includes null — confirming undefined is the sentinel, not null', () => {
      const mgr = new ObservableManager<string | null>('Nullable', () => null);
      const fn = jest.fn();
      mgr.subscribe(fn);
      expect(fn).toHaveBeenCalledWith(null);
    });

    it('does not re-seed already-subscribed listeners on subsequent notify calls', () => {
      const obs = makeSeeded('initial');
      const fn = jest.fn();
      obs.subscribe(fn);
      obs.emit('update');
      expect(fn).toHaveBeenNthCalledWith(1, 'initial');
      expect(fn).toHaveBeenNthCalledWith(2, 'update');
      expect(fn).toHaveBeenCalledTimes(2);
    });
  });

  describe('clearListeners', () => {
    it('removes all listeners so no one is called after wipe', () => {
      const obs = makePlain();
      const fn1 = jest.fn();
      const fn2 = jest.fn();
      obs.subscribe(fn1);
      obs.subscribe(fn2);
      obs.wipe();
      obs.emit(1);
      expect(fn1).not.toHaveBeenCalled();
      expect(fn2).not.toHaveBeenCalled();
    });
  });
});
