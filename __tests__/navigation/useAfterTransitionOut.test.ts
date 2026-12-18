import { renderHook } from '@testing-library/react-native';
import { useAfterTransitionOut } from '../../src/hooks/useAfterTransitionOut';

type TransitionEndHandler = (event: { data: { closing: boolean } }) => void;
let transitionEndHandler: TransitionEndHandler | undefined;
const mockUnsubscribe = jest.fn();

const mockNavigation = {
  addListener: jest.fn((event: string, handler: TransitionEndHandler) => {
    if (event === 'transitionEnd') transitionEndHandler = handler;
    return mockUnsubscribe;
  }),
};

jest.mock('../../src/navigation', () => ({
  useAppNavigation: () => mockNavigation,
}));

const emitTransitionEnd = (closing: boolean) => transitionEndHandler?.({ data: { closing } });

describe('useAfterTransitionOut', () => {
  beforeEach(() => {
    transitionEndHandler = undefined;
    jest.clearAllMocks();
  });

  it('runs the callback once this screen has finished transitioning out', async () => {
    const { result } = await renderHook(() => useAfterTransitionOut());
    const callback = jest.fn();

    result.current(callback);
    expect(callback).not.toHaveBeenCalled();

    emitTransitionEnd(true);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('ignores this screen transitioning in', async () => {
    const { result } = await renderHook(() => useAfterTransitionOut());
    const callback = jest.fn();

    result.current(callback);
    emitTransitionEnd(false);

    expect(callback).not.toHaveBeenCalled();
  });

  it('runs the callback only once', async () => {
    const { result } = await renderHook(() => useAfterTransitionOut());
    const callback = jest.fn();

    result.current(callback);
    emitTransitionEnd(true);
    emitTransitionEnd(true);

    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('does nothing on a transition out with no pending callback', async () => {
    await renderHook(() => useAfterTransitionOut());
    expect(() => emitTransitionEnd(true)).not.toThrow();
  });

  it('unsubscribes on unmount so a pending callback never runs', async () => {
    const { result, unmount } = await renderHook(() => useAfterTransitionOut());
    result.current(jest.fn());

    await unmount();

    expect(mockUnsubscribe).toHaveBeenCalledTimes(1);
  });
});
