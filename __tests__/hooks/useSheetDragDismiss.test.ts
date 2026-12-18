import { Animated, PanResponder, type PanResponderCallbacks } from 'react-native';
import { renderHook } from '@testing-library/react-native';
import { useSheetDragDismiss } from '../../src/hooks/useSheetDragDismiss';

const SHEET_HEIGHT = 400;

async function setup({ enabled = true, closing = false } = {}) {
  const createSpy = jest.spyOn(PanResponder, 'create');
  const onClose = jest.fn();
  const slideAnim = new Animated.Value(0);

  const { result, rerender } = await renderHook(
    (props: { closing: boolean }) =>
      useSheetDragDismiss({
        slideAnim,
        onClose,
        enabled,
        claimTouchStart: true,
        closing: props.closing,
      }),
    { initialProps: { closing } },
  );
  result.current.onSheetLayout({ nativeEvent: { layout: { height: SHEET_HEIGHT } } } as never);

  const config = createSpy.mock.calls[0][0] as PanResponderCallbacks;
  createSpy.mockRestore();

  const drag = (dy: number) => config.onPanResponderMove?.(null as never, { dy } as never);
  const release = (dy: number, vy: number) =>
    config.onPanResponderRelease?.(null as never, { dy, vy } as never);

  return { config, onClose, slideAnim, drag, release, rerender };
}

describe('useSheetDragDismiss', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('dismisses when dragged past half the sheet', async () => {
    const { onClose, drag, release } = await setup();

    drag(SHEET_HEIGHT * 0.75);
    release(SHEET_HEIGHT * 0.75, 0);

    expect(onClose).toHaveBeenCalled();
  });

  it('dismisses on a downward fling', async () => {
    const { onClose, drag, release } = await setup();

    drag(30);
    release(30, 1.5);

    expect(onClose).toHaveBeenCalled();
  });

  it('does not dismiss after a short, slow drag', async () => {
    const { onClose, drag, release } = await setup();

    drag(40);
    release(40, 0);

    expect(onClose).not.toHaveBeenCalled();
  });

  it('never starts a drag when the sheet is not dismissible', async () => {
    const { config } = await setup({ enabled: false });

    expect(config.onMoveShouldSetPanResponder?.(null as never, { dy: 200, dx: 0 } as never)).toBe(
      false,
    );
  });

  it('never starts a gesture while the sheet is closing', async () => {
    const { config } = await setup({ closing: true });

    expect(config.onStartShouldSetPanResponder?.(null as never, {} as never)).toBe(false);
    expect(config.onMoveShouldSetPanResponder?.(null as never, { dy: 200, dx: 0 } as never)).toBe(
      false,
    );
  });

  it('leaves slideAnim to the close animation when a drag outlives the close', async () => {
    const springSpy = jest.spyOn(Animated, 'spring');
    const { config, onClose, slideAnim, drag, release } = await setup({ closing: true });
    const setValueSpy = jest.spyOn(slideAnim, 'setValue');

    drag(40);
    release(40, 0);
    config.onPanResponderTerminate?.(null as never, {} as never);

    expect(setValueSpy).not.toHaveBeenCalled();
    expect(springSpy).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    springSpy.mockRestore();
  });

  it('settles back when the owner ignores a dismissing swipe', async () => {
    jest.useFakeTimers();
    const springSpy = jest.spyOn(Animated, 'spring');
    const { onClose, drag, release } = await setup();

    drag(SHEET_HEIGHT * 0.75);
    release(SHEET_HEIGHT * 0.75, 1.5);
    jest.runOnlyPendingTimers();

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(springSpy).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ toValue: 0 }),
    );
    springSpy.mockRestore();
  });

  it('leaves slideAnim to the close animation when the owner closes after a swipe', async () => {
    jest.useFakeTimers();
    const springSpy = jest.spyOn(Animated, 'spring');
    const { drag, release, rerender } = await setup();

    drag(SHEET_HEIGHT * 0.75);
    release(SHEET_HEIGHT * 0.75, 1.5);
    await rerender({ closing: true });
    jest.runOnlyPendingTimers();

    expect(springSpy).not.toHaveBeenCalled();
    springSpy.mockRestore();
  });
});
