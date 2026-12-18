import React from 'react';
import { Alert, type AlertButton } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';

import { SweepKeyProvider, useSweepKey } from '../../src/contexts';
import { Routes } from '../../src/navigation/types';
import { QrScannerScreen } from '../../src/screens/qrscanner/QrScannerScreen';
import { secureScreenService } from '../../src/services/secureScreen/secureScreenService';
import { logger } from '../../src/utils/logger';

// The canonical Casascius mini key and the P2WPKH address it controls, as in chipKey.test.ts.
const MINI_KEY = 'S6c56bnXQiBjk9mqSYE7ykVQ7NzrRy';
const CHIP_ADDRESS = 'bc1q77xpty0n7d8arl3nnhphzp5m0dyjhumsv7usuc';
// A valid key for some other address.
const OTHER_WIF = 'L1aW4aubDFB7yfras2S1mN3bqg9nwySY8nkoLmJebSLD5BWv3ENZ';

const mockNavigation = {
  goBack: jest.fn(),
  navigate: jest.fn(),
  replace: jest.fn(),
  setParams: jest.fn(),
  dispatch: jest.fn(),
};
const mockSetScanResult = jest.fn();
const mockReleaseScan = jest.fn();
let mockParams: Record<string, unknown> = {};
let mockOnCode: (value: string) => void = () => undefined;

jest.mock('react-native-vision-camera', () => ({ Camera: () => null }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
// Ships ESM that jest's transformIgnorePatterns does not cover.
jest.mock('@react-navigation/native', () => ({ useRoute: () => ({ params: mockParams }) }));
jest.mock('../../src/navigation', () => ({
  Routes: jest.requireActual('../../src/navigation/types').Routes,
  useAppNavigation: () => mockNavigation,
}));
// Each icon renders under its own name, so a hidden button is a missing icon.
jest.mock('../../src/components', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { createElement } = require('react');
  const { Text, TouchableOpacity, View } = require('react-native');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return {
    AquaIcon: new Proxy(
      {},
      { get: (_target, name) => () => createElement(View, { testID: `icon-${String(name)}` }) },
    ),
    AquaButton: {
      tertiary: ({ text, onPress }: { text: string; onPress: () => void }) =>
        createElement(TouchableOpacity, { onPress }, createElement(Text, null, text)),
    },
  };
});
jest.mock('../../src/components/QrScanner', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { createElement } = require('react');
  const { TouchableOpacity } = require('react-native');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return {
    GlassButton: ({ icon, onPress }: { icon: React.ReactNode; onPress: () => void }) =>
      createElement(TouchableOpacity, { onPress }, icon),
    ScannerOverlay: () => null,
  };
});
// The camera is the scanner's only way to read a key; the test plays the part of a decoded frame.
jest.mock('../../src/components/QrScanner/useQrCamera', () => ({
  useQrCamera: ({ onCode }: { onCode: (value: string) => void }) => {
    mockOnCode = onCode;
    return {
      device: {},
      permission: 'granted',
      isActive: true,
      torch: 'off',
      toggleTorch: jest.fn(),
      codeScanner: {},
      releaseScan: mockReleaseScan,
    };
  },
}));
jest.mock('../../src/services', () => ({
  useQrScanner: () => ({
    parseQrAddressScan: jest.fn(),
    parseQrSeedScan: jest.fn(),
    processImage: jest.fn(),
  }),
  QrScannerResultType: {},
  QrScannerInvalidQrParametersException: class extends Error {},
  useErrorMessage: () => ({ formatError: (error: Error) => error.message }),
  Asset: { fromId: jest.fn() },
  AssetId: {},
  useSecureScreen: jest.requireActual('../../src/services/secureScreen/useSecureScreen')
    .useSecureScreen,
  useTranslation: () => ({ t: (key: string) => key }),
}));
// The real hook runs; only the native window flag beneath it is stubbed.
jest.mock('../../src/services/secureScreen/secureScreenService', () => ({
  secureScreenService: { acquire: jest.fn(), release: jest.fn() },
}));
// The real parser runs, so the key in the context is one proven against the printed address.
jest.mock('../../src/services/pokerchip', () => ({
  ChipUnsupportedAddressError: jest.requireActual('../../src/services/pokerchip/chipErrors')
    .ChipUnsupportedAddressError,
  isChipAddress: () => false,
  normalizeChipScan: (scanned: string) => scanned,
  parseChipKey: jest.requireActual('../../src/services/pokerchip/chipKey').parseChipKey,
}));
jest.mock('../../src/contexts', () => {
  const actual = jest.requireActual('../../src/contexts/SweepKeyContext');
  return {
    SweepKeyProvider: actual.SweepKeyProvider,
    useSweepKey: actual.useSweepKey,
    useScanResult: () => ({ set: mockSetScanResult }),
  };
});

let sweepKey: ReturnType<typeof useSweepKey>;
const ContextProbe = () => {
  sweepKey = useSweepKey();
  return null;
};

async function openScanner(params: Record<string, unknown>) {
  mockParams = params;
  return await render(
    <SweepKeyProvider>
      <ContextProbe />
      <QrScannerScreen />
    </SweepKeyProvider>,
  );
}

/** Everything the scanner told the navigator, the scan-result context or the log. */
const everythingSaid = () =>
  JSON.stringify([
    ...Object.values(mockNavigation).map(fn => fn.mock.calls),
    mockSetScanResult.mock.calls,
    logger.getHistory(),
  ]);

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('QrScannerScreen in chipKey mode', () => {
  it('offers no paste or gallery, blocks screenshots, and offers to type the key instead', async () => {
    const ordinary = await openScanner({ source: 'chip' });
    expect(ordinary.getByTestId('icon-paste')).toBeOnTheScreen();
    expect(secureScreenService.acquire).not.toHaveBeenCalled();
    await ordinary.unmount();

    const screen = await openScanner({ source: 'chipKey', chipAddress: CHIP_ADDRESS });

    // Either would leave the key in the clipboard or a photo.
    expect(screen.queryByTestId('icon-paste')).toBeNull();
    expect(screen.queryByTestId('icon-gallery')).toBeNull();
    expect(secureScreenService.acquire).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByText('bitcoinChipEnterKeyManually'));
    expect(mockNavigation.navigate).toHaveBeenCalledWith(Routes.POKERCHIP_KEY_ENTRY, {
      chipAddress: CHIP_ADDRESS,
    });
  });

  it('hands back only a key that controls the chip, and only through the context', async () => {
    await openScanner({ source: 'chipKey', chipAddress: CHIP_ADDRESS });

    await act(() => mockOnCode(OTHER_WIF));
    expect(sweepKey.has()).toBe(false);
    expect(mockNavigation.goBack).not.toHaveBeenCalled();
    const buttons = (Alert.alert as jest.Mock).mock.calls[0][2] as AlertButton[];
    await act(() => buttons[0].onPress?.());
    expect(mockReleaseScan).toHaveBeenCalledTimes(1);

    await act(() => mockOnCode(MINI_KEY));
    expect(mockNavigation.goBack).toHaveBeenCalledWith();
    expect(sweepKey.take()?.scriptType).toBe('p2wpkh');
    expect(mockNavigation.navigate).not.toHaveBeenCalled();
    expect(mockSetScanResult).not.toHaveBeenCalled();
    expect(everythingSaid()).not.toContain(MINI_KEY);
    expect(everythingSaid()).not.toContain(OTHER_WIF);
  });
});
