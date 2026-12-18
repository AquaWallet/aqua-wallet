import { useRef, type MutableRefObject } from 'react';

// Written during render (not in an effect) so gesture/rAF callbacks never read a frame-old value.
export function useLatestRef<T>(value: T): MutableRefObject<T> {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}
