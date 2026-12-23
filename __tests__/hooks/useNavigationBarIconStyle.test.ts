import { renderHook } from '@testing-library/react-native';
import { Platform } from 'react-native';
import SystemNavigationBar from 'react-native-system-navigation-bar';
import { useNavigationBarIconStyle } from '../../src/hooks/useNavigationBarIconStyle';
import type { NavigationBarIconStyle } from '../../src/hooks/useNavigationBarIconStyle';

jest.mock('react-native-system-navigation-bar', () => ({
  setBarColor: jest.fn(),
  setBarStyle: jest.fn(),
}));

const mockSetColor = jest.mocked(SystemNavigationBar.setBarColor);
const mockSetStyle = jest.mocked(SystemNavigationBar.setBarStyle);

interface Props {
  iconStyle: NavigationBarIconStyle;
}

const declare = async (iconStyle: NavigationBarIconStyle) =>
  await renderHook((props: Props) => useNavigationBarIconStyle(props.iconStyle), {
    initialProps: { iconStyle },
  });

const lastApplied = () => mockSetStyle.mock.calls.at(-1);

describe('useNavigationBarIconStyle', () => {
  // The stack is module state: every test unmounts what it mounted, so the next starts empty.
  const mounted: Array<Awaited<ReturnType<typeof declare>>> = [];
  const mount = async (iconStyle: NavigationBarIconStyle) => {
    const hook = await declare(iconStyle);
    mounted.push(hook);
    return hook;
  };
  const setAndroidVersion = (sdk: number) =>
    jest.spyOn(Platform, 'Version', 'get').mockReturnValue(sdk);

  beforeEach(() => {
    jest.replaceProperty(Platform, 'OS', 'android');
    setAndroidVersion(36);
    jest.clearAllMocks();
  });

  afterEach(async () => {
    for (const hook of mounted.splice(0)) await hook.unmount();
  });

  it.each([29, 34, 36])(
    'styles the navigation bar only and never colours it on API %i',
    async sdk => {
      setAndroidVersion(sdk);

      await mount('light');

      expect(mockSetStyle.mock.calls).toEqual([['light', 'navigation']]);
      expect(mockSetColor).not.toHaveBeenCalled();
    },
  );

  it('clears the scrim React Native leaves below Android 10', async () => {
    setAndroidVersion(28);

    await mount('light');

    expect(mockSetColor.mock.calls).toEqual([
      ['transparent', { bar: 'navigation', style: 'light' }],
    ]);
  });

  it('lets a later caller win and hands the bar back when it unmounts', async () => {
    await mount('dark');
    const covering = await mount('light');
    expect(lastApplied()).toEqual(['light', 'navigation']);

    await covering.unmount();

    expect(lastApplied()).toEqual(['dark', 'navigation']);
  });

  it('keeps the covering style when a covered caller unmounts', async () => {
    const covered = await mount('dark');
    await mount('light');

    await covered.unmount();

    expect(lastApplied()).toEqual(['light', 'navigation']);
  });

  it('does not lift a covered caller above the one covering it when its style changes', async () => {
    const covered = await mount('dark');
    const covering = await mount('dark');
    mockSetStyle.mockClear();

    await covered.rerender({ iconStyle: 'light' });
    expect(mockSetStyle).not.toHaveBeenCalled();

    await covering.unmount();
    expect(lastApplied()).toEqual(['light', 'navigation']);
  });

  it('applies a style change on the top caller straight away', async () => {
    const top = await mount('dark');

    await top.rerender({ iconStyle: 'light' });

    expect(lastApplied()).toEqual(['light', 'navigation']);
  });

  it('never calls the native bar off Android', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');

    const hook = await mount('light');
    await hook.rerender({ iconStyle: 'dark' });

    expect(mockSetStyle).not.toHaveBeenCalled();
    expect(mockSetColor).not.toHaveBeenCalled();
  });
});
