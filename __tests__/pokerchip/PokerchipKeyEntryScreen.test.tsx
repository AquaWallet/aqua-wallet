import React from 'react';
import { Animated } from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';

import { Routes } from '../../src/navigation/types';
import { PokerchipKeyEntryScreen } from '../../src/screens/pokerchip/PokerchipKeyEntryScreen';
import { parseChipKey } from '../../src/services/pokerchip/chipKey';
import { secureScreenService } from '../../src/services/secureScreen/secureScreenService';
import { expectNoSecretsLogged } from '../kit/helpers';

// The canonical Casascius mini key and the P2WPKH address it controls, as in chipKey.test.ts.
const MINI_KEY = 'S6c56bnXQiBjk9mqSYE7ykVQ7NzrRy';
const CHIP_ADDRESS = 'bc1q77xpty0n7d8arl3nnhphzp5m0dyjhumsv7usuc';
// A valid key for some other address.
const OTHER_WIF = 'L1aW4aubDFB7yfras2S1mN3bqg9nwySY8nkoLmJebSLD5BWv3ENZ';

const mockNavigation = { goBack: jest.fn(), navigate: jest.fn(), popTo: jest.fn() };
const mockPut = jest.fn();

jest.mock('../../src/navigation', () => ({
  Routes: jest.requireActual('../../src/navigation/types').Routes,
  useAppNavigation: () => mockNavigation,
}));
// Ships ESM that jest's transformIgnorePatterns does not cover.
jest.mock('@react-navigation/native', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { useEffect } = require('react');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return {
    useRoute: () => ({ params: { chipAddress: CHIP_ADDRESS } }),
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
  };
});
jest.mock('react-native-safe-area-context', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { createElement } = require('react');
  const { View } = require('react-native');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return {
    SafeAreaView: ({ children }: { children: React.ReactNode }) =>
      createElement(View, null, children),
  };
});
// The design-system barrel pulls in untransformed native libraries, so it is stubbed down. The
// field, the button and the text are the real components: a prop asserted on the TextInput below
// is one that actually reaches the native input through AquaTextField.
jest.mock('../../src/components', () => ({
  AquaButton: jest.requireActual('../../src/components/Button/AquaButton').AquaButton,
  AquaText: jest.requireActual('../../src/components/Text/AquaText').AquaText,
  AquaTextField: jest.requireActual('../../src/components/TextField/AquaTextField').AquaTextField,
  AquaTopAppBar: () => null,
}));
jest.mock('../../src/theme/theme', () => ({
  useAquaTheme: () => ({
    theme: { colors: new Proxy({}, { get: (_target, name) => String(name) }), boxShadow: {} },
  }),
}));
jest.mock('../../src/services', () => ({
  useErrorMessage: () => ({
    formatError: (error: { toLocalizedMessage: (ctx: { t: (key: string) => string }) => string }) =>
      error.toLocalizedMessage({ t: key => key }),
  }),
  useSecureScreen: jest.requireActual('../../src/services/secureScreen/useSecureScreen')
    .useSecureScreen,
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('../../src/services/secureScreen/secureScreenService', () => ({
  secureScreenService: { acquire: jest.fn(), release: jest.fn() },
}));
// The real parser runs, so the refusal below is the parser's own.
jest.mock('../../src/services/pokerchip', () => ({
  parseChipKey: jest.requireActual('../../src/services/pokerchip/chipKey').parseChipKey,
}));
jest.mock('../../src/contexts', () => ({ useSweepKey: () => ({ put: mockPut }) }));

const keyField = (screen: Awaited<ReturnType<typeof render>>) =>
  screen.getByPlaceholderText('bitcoinChipKeyEntryPlaceholder');

beforeEach(() => {
  jest.clearAllMocks();
  // The field's label animation would otherwise leave frames queued past the end of the test.
  jest.spyOn(Animated, 'timing').mockImplementation((value, config) => ({
    start: () => (value as Animated.Value).setValue(config.toValue as number),
    stop: jest.fn(),
    reset: jest.fn(),
  }));
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('PokerchipKeyEntryScreen', () => {
  it('hardens the field against suggestions, autofill and paste, and blocks screenshots', async () => {
    const screen = await render(<PokerchipKeyEntryScreen />);

    expect(keyField(screen).props).toMatchObject({
      autoCapitalize: 'none',
      autoCorrect: false,
      spellCheck: false,
      autoComplete: 'off',
      importantForAutofill: 'no',
      textContentType: 'none',
      keyboardType: 'visible-password',
      contextMenuHidden: true,
    });
    // Not even false: on Android that setter clears the visible-password bits, and with them the
    // keyboard's promise of no suggestions.
    expect(keyField(screen).props.secureTextEntry).toBeUndefined();
    expect(secureScreenService.acquire).toHaveBeenCalledTimes(1);

    await screen.unmount();
    expect(secureScreenService.release).toHaveBeenCalledTimes(1);
  });

  it('hands over only a key that controls the chip, and puts it nowhere but the context', async () => {
    const screen = await render(<PokerchipKeyEntryScreen />);

    await fireEvent.changeText(keyField(screen), OTHER_WIF);
    await fireEvent.press(screen.getByText('continueLabel'));
    expect(screen.getByText('bitcoinChipKeyMismatch')).toBeOnTheScreen();
    expect(mockPut).not.toHaveBeenCalled();

    await fireEvent.changeText(keyField(screen), 'S6c56 bnXQi Bjk9m qSYE7 ykVQ7 NzrRy');
    await fireEvent.press(screen.getByText('continueLabel'));
    expect(mockPut).toHaveBeenCalledTimes(1);
    expect(mockPut).toHaveBeenCalledWith(parseChipKey(MINI_KEY, CHIP_ADDRESS));
    // popTo replaces the target's params, so the balance screen has to get its address back.
    expect(mockNavigation.popTo).toHaveBeenCalledWith(Routes.POKERCHIP_BALANCE, {
      address: CHIP_ADDRESS,
    });

    const said = JSON.stringify(Object.values(mockNavigation).map(fn => fn.mock.calls));
    expect(said).not.toContain(OTHER_WIF);
    expect(said).not.toContain(MINI_KEY.slice(0, 10));
    expectNoSecretsLogged([OTHER_WIF, MINI_KEY.slice(0, 10)]);
  });
});
