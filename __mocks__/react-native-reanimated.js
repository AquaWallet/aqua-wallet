/* global jest */
// The upstream mock imports native initialization, which registers an unsupported CSS event bridge.
jest.mock('react-native-reanimated/src/initializers.native', () => ({
  initializeReanimatedModule: jest.fn(),
}));
const mock = jest.requireActual('react-native-reanimated/mock');
const React = jest.requireActual('react');

// Gesture Handler subscribes to shared config values; the upstream mock omits these methods.
function useSharedValue(initial) {
  const ref = React.useRef(null);
  if (!ref.current) {
    let value = initial;
    const listeners = new Map();
    const set = next => {
      value = typeof next === 'function' ? next(value) : next;
      listeners.forEach(listener => listener(value));
    };
    ref.current = {
      _isReanimatedSharedValue: true,
      get value() {
        return value;
      },
      set value(next) {
        set(next);
      },
      get: () => value,
      set,
      addListener: (id, listener) => listeners.set(id, listener),
      removeListener: id => listeners.delete(id),
      modify: modifier => set(modifier),
    };
  }
  return ref.current;
}
module.exports = { ...mock, useReducedMotion: () => true, useSharedValue };
