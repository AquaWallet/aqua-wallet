import React from 'react';
import { Text } from 'react-native';
import { act, render } from '@testing-library/react-native';
import { AppLockProvider, useReportAppLock } from '../../src/contexts/AppLockContext';
import { useAppSheets } from '../../src/contexts/appSheets/appSheetContext';
import { AppSheetProvider } from '../../src/contexts/appSheets/AppSheetProvider';

jest.mock('../../src/components', () => {
  const { Text: MockText } = jest.requireActual('react-native');
  return {
    AquaModalSheet: ({ visible, title }: { visible: boolean; title: string }) =>
      visible ? <MockText>{title}</MockText> : null,
  };
});
jest.mock('../../src/components/Icon/AquaIcon', () => ({
  AquaIcon: new Proxy({}, { get: () => () => null }),
}));
jest.mock('../../src/services', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('../../src/theme/theme', () => ({
  useAquaTheme: () => ({ theme: { colors: {} } }),
}));
jest.mock('../../src/navigation/navigationRef', () => ({ navigationRef: {} }));
jest.mock('../../src/navigation/navUtils', () => ({ popToScreen: jest.fn() }));

let showSheet: ReturnType<typeof useAppSheets>['show'];

const Harness: React.FC<{ locked: boolean }> = ({ locked }) => {
  useReportAppLock(locked);
  showSheet = useAppSheets().show;
  return <Text>home</Text>;
};

const renderApp = (locked: boolean) =>
  render(
    <AppLockProvider>
      <AppSheetProvider>
        <Harness locked={locked} />
      </AppSheetProvider>
    </AppLockProvider>,
  );

describe('AppSheetProvider while the app is locked', () => {
  it('holds a sheet requested while locked until unlock', async () => {
    const app = await renderApp(true);
    await act(() => showSheet({ type: 'swapComplete', orderId: 'order-1' }));
    expect(app.queryByText('homeSwapCompleteTitle')).toBeNull();

    await app.rerender(
      <AppLockProvider>
        <AppSheetProvider>
          <Harness locked={false} />
        </AppSheetProvider>
      </AppLockProvider>,
    );
    expect(app.getByText('homeSwapCompleteTitle')).toBeTruthy();
  });

  it('shows a sheet straight away when unlocked', async () => {
    const app = await renderApp(false);
    await act(() => showSheet({ type: 'swapComplete' }));
    expect(app.getByText('homeSwapCompleteTitle')).toBeTruthy();
  });
});
