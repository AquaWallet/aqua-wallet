import { renderHook } from '@testing-library/react-native';
import { Platform } from 'react-native';
import SystemNavigationBar from 'react-native-system-navigation-bar';
import { useNavigationBarColor } from '../../src/hooks/useNavigationBarColor';
import type { NavigationBarIconStyle } from '../../src/hooks/useNavigationBarColor';

jest.mock('react-native-system-navigation-bar', () => ({
  setBarColor: jest.fn(),
}));

const mockSetColor = jest.mocked(SystemNavigationBar.setBarColor);
const nav = (style: NavigationBarIconStyle) => ({ bar: 'navigation', style });

interface Props {
  color: string;
  iconStyle: NavigationBarIconStyle;
}

const declare = async (color: string, iconStyle: NavigationBarIconStyle = 'dark') =>
  await renderHook((props: Props) => useNavigationBarColor(props.color, props.iconStyle), {
    initialProps: { color, iconStyle },
  });

const lastApplied = () => mockSetColor.mock.calls.at(-1);

describe('useNavigationBarColor', () => {
  // The stack is module state: every test unmounts what it mounted, so the next starts empty.
  const mounted: Array<Awaited<ReturnType<typeof declare>>> = [];
  const mount = async (color: string, iconStyle?: NavigationBarIconStyle) => {
    const hook = await declare(color, iconStyle);
    mounted.push(hook);
    return hook;
  };

  beforeEach(() => {
    jest.replaceProperty(Platform, 'OS', 'android');
    jest.clearAllMocks();
  });

  afterEach(async () => {
    for (const hook of mounted.splice(0)) await hook.unmount();
  });

  it('applies its colour to the navigation bar only', async () => {
    await mount('blue', 'light');

    expect(mockSetColor).toHaveBeenCalledWith('blue', nav('light'));
  });

  it('lets a later caller win and hands the bar back when it unmounts', async () => {
    await mount('aqua');
    const covering = await mount('theme', 'light');
    expect(lastApplied()).toEqual(['theme', nav('light')]);

    await covering.unmount();

    expect(lastApplied()).toEqual(['aqua', nav('dark')]);
  });

  it('keeps the covering colour when a covered caller unmounts', async () => {
    const covered = await mount('aqua');
    await mount('theme');

    await covered.unmount();

    expect(lastApplied()).toEqual(['theme', nav('dark')]);
  });

  it('does not lift a covered caller above the one covering it when its colour changes', async () => {
    const covered = await mount('light-theme');
    const covering = await mount('brand', 'light');
    mockSetColor.mockClear();

    await covered.rerender({ color: 'dark-theme', iconStyle: 'light' });
    expect(mockSetColor).not.toHaveBeenCalled();

    await covering.unmount();
    expect(lastApplied()).toEqual(['dark-theme', nav('light')]);
  });

  it('applies a colour change on the top caller straight away', async () => {
    const top = await mount('light-theme');

    await top.rerender({ color: 'dark-theme', iconStyle: 'light' });

    expect(lastApplied()).toEqual(['dark-theme', nav('light')]);
  });

  it('never calls the native bar off Android', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');

    const hook = await mount('blue');
    await hook.rerender({ color: 'red', iconStyle: 'dark' });

    expect(mockSetColor).not.toHaveBeenCalled();
  });
});
