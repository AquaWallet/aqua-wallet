/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';

import { SendAssetScreen } from '../../src/screens/send/SendAssetScreen';
import { ScanResultProvider, useScanResult } from '../../src/contexts/ScanResultContext';
import { AssetId } from '../../src/services/wallet/types';
import { BITCOIN_P2WPKH } from '../kit/vectors/addresses';

const ADDRESS = BITCOIN_P2WPKH.value;
// SendAssetAddressPage's validation debounce for an on-chain address.
const VALIDATION_DEBOUNCE_MS = 300;

jest.mock('../../src/navigation', () => ({
  Routes: jest.requireActual('../../src/navigation/types').Routes,
  useAppNavigation: () => ({ addListener: () => () => {} }),
}));
// Ships ESM that jest's transformIgnorePatterns does not cover.
jest.mock('@react-navigation/native', () => ({
  useRoute: () => ({ params: { assetId: 'btc' } }),
  useFocusEffect: (effect: () => void) => require('react').useEffect(effect, [effect]),
}));
jest.mock('../../src/theme/theme', () => ({
  useAquaTheme: () => ({ theme: { colors: new Proxy({}, { get: () => 'black' }) } }),
}));
jest.mock('../../src/screens/shared', () => ({}));
// The real Address page; the Amount step only shows which address it was handed.
jest.mock('../../src/screens/send/index', () => {
  const { createElement } = require('react');
  const { Text } = require('react-native');
  return {
    ...jest.requireActual('../../src/screens/send/SendAssetAddressPage'),
    SendAssetAmountPage: ({ address }: { address: string }) =>
      createElement(Text, null, `amount-page:${address}`),
  };
});
// The × button is real; its icon becomes a text target, since the button has no label.
jest.mock('../../src/components/Icon/AquaIcon', () => {
  const { createElement } = require('react');
  const { Text } = require('react-native');
  return {
    ...jest.requireActual('../../src/components/Icon/AquaIcon'),
    CloseIcon: () => createElement(Text, null, 'clear-input'),
  };
});
jest.mock('../../src/components', () => {
  const { createElement } = require('react');
  const { Pressable, Text } = require('react-native');
  return {
    ...require('../../src/components/Icon/AquaIcon'),
    ...jest.requireActual('../../src/components/Text/AquaText'),
    ...jest.requireActual('../../src/components/Button/AquaButton'),
    ...jest.requireActual('../../src/components/TextField/AquaTextField'),
    ...jest.requireActual('../../src/components/ColoredText/AquaColoredText'),
    AquaModalSheet: () => null,
    useAquaToast: () => ({}),
    useAquaTopAppBarHeight: () => 0,
    AquaTopAppBar: ({ onBackPressed }: { onBackPressed: () => void }) =>
      createElement(Pressable, { onPress: onBackPressed }, createElement(Text, null, 'back')),
  };
});
// Address validation is not under test here: every non-empty input is a valid BTC address.
jest.mock('../../src/services', () => ({
  ...jest.requireActual('../../src/services/wallet/types'),
  ...jest.requireActual('../../src/services/address/patterns'),
  ...jest.requireActual('../../src/services/utils/format/constants'),
  useTranslation: () => ({ t: (key: string) => key }),
  useUtils: () => ({}),
  useAddressValidator: () => ({}),
  useErrorMessage: () => ({}),
  useWallet: () => ({}),
  useAssetVisibility: () => ({}),
  useSendAddressValidation: () => ({
    validateAddress: async (address: string) => ({ isValid: true, parsedAddress: { address } }),
    getLightningSendLimits: () => null,
  }),
}));

let scan: ReturnType<typeof useScanResult>['set'];
function ScannerProbe() {
  scan = useScanResult().set;
  return null;
}

const scanAddress = () =>
  act(() => scan({ kind: 'address', address: ADDRESS, assetId: AssetId.BTC }));
const finishValidation = () => act(() => jest.advanceTimersByTime(VALIDATION_DEBOUNCE_MS));

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('SendAssetScreen', () => {
  it('fills the address again when the same address is rescanned after the field was cleared', async () => {
    const screen = await render(
      <ScanResultProvider>
        <ScannerProbe />
        <SendAssetScreen />
      </ScanResultProvider>,
    );

    await scanAddress();
    await finishValidation();
    expect(screen.getByText(`amount-page:${ADDRESS}`)).toBeOnTheScreen();

    await fireEvent.press(screen.getByText('back'));
    expect(screen.getByDisplayValue(ADDRESS)).toBeOnTheScreen();

    await fireEvent.press(screen.getByText('clear-input'));
    expect(screen.queryByDisplayValue(ADDRESS)).not.toBeOnTheScreen();

    await scanAddress();
    expect(screen.getByDisplayValue(ADDRESS)).toBeOnTheScreen();

    await finishValidation();
    expect(screen.getByText(`amount-page:${ADDRESS}`)).toBeOnTheScreen();
  });
});
