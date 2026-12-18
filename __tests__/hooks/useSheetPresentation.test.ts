import { PanResponder, type PanResponderCallbacks } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import { useSheetPresentation } from '../../src/hooks/useSheetPresentation';

// Under jest RN swaps in AnimatedMock (instant animations) and the native driver never reports
// completion, so the close animation has to run for real on the JS driver to have a "mid-close".
jest.mock('react-native/Libraries/Animated/AnimatedExports', () =>
  jest.requireActual('react-native/Libraries/Animated/AnimatedImplementation'),
);
jest.mock('react-native/src/private/animated/NativeAnimatedHelper', () => {
  const actual = jest.requireActual('react-native/src/private/animated/NativeAnimatedHelper');
  return {
    __esModule: true,
    default: { ...actual.default, shouldUseNativeDriver: () => false },
  };
});

const SHEET_HEIGHT = 400;
const PAST_ANIMATION = 400;

async function setup({ claimTouchStart }: { claimTouchStart: boolean }) {
  const createSpy = jest.spyOn(PanResponder, 'create');
  const onClose = jest.fn();

  const hook = await renderHook(
    ({ visible }: { visible: boolean }) =>
      useSheetPresentation({ visible, onClose, claimTouchStart }),
    { initialProps: { visible: true } },
  );
  hook.result.current.onSheetLayout({
    nativeEvent: { layout: { height: SHEET_HEIGHT } },
  } as never);

  const config = createSpy.mock.calls[0][0] as PanResponderCallbacks;
  createSpy.mockRestore();

  return { ...hook, config, onClose };
}

describe('useSheetPresentation', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('hides the modal when a touch lands on the sheet during the close animation', async () => {
    const { result, rerender, config } = await setup({ claimTouchStart: true });
    await act(async () => {
      jest.advanceTimersByTime(PAST_ANIMATION);
    });

    await rerender({ visible: false });
    await act(async () => {
      jest.advanceTimersByTime(100);
    });

    config.onStartShouldSetPanResponder?.(null as never, {} as never);
    config.onPanResponderRelease?.(null as never, { dy: 0, vy: 0 } as never);
    config.onPanResponderTerminate?.(null as never, {} as never);

    await act(async () => {
      jest.advanceTimersByTime(PAST_ANIMATION);
    });

    expect(result.current.isModalVisible).toBe(false);
  });

  it('dismisses on a drag when the sheet does not claim the touch start', async () => {
    const { config, onClose } = await setup({ claimTouchStart: false });

    expect(config.onStartShouldSetPanResponder?.(null as never, {} as never)).toBe(false);
    expect(config.onMoveShouldSetPanResponder?.(null as never, { dy: 200, dx: 0 } as never)).toBe(
      true,
    );

    config.onPanResponderMove?.(null as never, { dy: SHEET_HEIGHT * 0.75 } as never);
    config.onPanResponderRelease?.(null as never, { dy: SHEET_HEIGHT * 0.75, vy: 0 } as never);

    expect(onClose).toHaveBeenCalled();
  });
});
