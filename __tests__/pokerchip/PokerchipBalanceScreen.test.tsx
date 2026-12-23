import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';

import { chip, dummyChipKey, isZeroed, liquidChip } from './chip.helper';
import { SweepKeyProvider, useSweepKey } from '../../src/contexts';
import { Routes } from '../../src/navigation/types';
import { PokerchipBalanceScreen } from '../../src/screens/pokerchip/PokerchipBalanceScreen';
import { EsploraUnavailableError } from '../../src/services/esplora/esploraErrors';
import { chipService, type ChipBalance } from '../../src/services/pokerchip/ChipService';

import type { ChipSweepBlocker } from '../../src/services/pokerchip/chipSweepReadiness';
import { lbtcAsset } from '../utils/mocks.helper';

const CHIP_ADDRESS = 'bc1q77xpty0n7d8arl3nnhphzp5m0dyjhumsv7usuc';
const SWEEP_TO_WALLET = 'bitcoinChipSweepToWallet';
const PEEL_WARNING = 'bitcoinChipPeelWarningTitle';
const BALANCE_ERROR = 'pokerChipBalanceError';
const LEAVES_FUNDS = 'bitcoinChipSweepLeavesFunds';
const LIQUID_UNAVAILABLE: ChipSweepBlocker = { kind: 'liquidUnavailable' };
const LIQUID_UNAVAILABLE_REASON = 'bitcoinChipSweepLiquidUnavailable';
const NEEDS_FEE_FUNDS: ChipSweepBlocker = {
  kind: 'needsFeeFunds',
  required: 44,
  feeAsset: lbtcAsset,
};
const NEEDS_FEE_FUNDS_REASON = 'bitcoinChipSweepNeedsFeeFunds {"amount":"44 sats"}';

const mockNavigation = { goBack: jest.fn(), navigate: jest.fn(), popTo: jest.fn() };
const mockFlags: Record<string, boolean> = {};
const mockFocusEffects = new Set<() => void>();
let mockFocused = true;
let mockBlocker: ChipSweepBlocker | undefined;
// Every render of a list row, a button or a caption, in order, as `title:trailing`,
// `button:text` or `text:caption`.
const mockRendered: string[] = [];
const mockCryptoCalls: unknown[][] = [];

jest.mock('../../src/navigation', () => ({
  Routes: jest.requireActual('../../src/navigation/types').Routes,
  useAppNavigation: () => mockNavigation,
}));
// Ships ESM that jest's transformIgnorePatterns does not cover. The focus effect runs as React
// Navigation runs it: while the screen is focused, again whenever it changes, and on every return.
jest.mock('@react-navigation/native', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { useEffect } = require('react');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return {
    useRoute: () => ({ params: { address: 'bc1q77xpty0n7d8arl3nnhphzp5m0dyjhumsv7usuc' } }),
    useFocusEffect: (effect: () => void) =>
      useEffect(() => {
        if (mockFocused) effect();
        mockFocusEffects.add(effect);
        return () => {
          mockFocusEffects.delete(effect);
        };
      }, [effect]),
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
jest.mock('../../src/components', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { createElement } = require('react');
  const { Text, TouchableOpacity, View } = require('react-native');
  /* eslint-enable @typescript-eslint/no-require-imports */
  const nothing = () => null;
  const button = (testID: string, onPress?: () => void, label?: string) =>
    createElement(
      TouchableOpacity,
      { key: testID, testID, onPress },
      createElement(Text, null, label),
    );
  const textButton = ({ text, onPress }: { text: string; onPress: () => void }) => {
    mockRendered.push(`button:${text}`);
    return button(`button-${text}`, onPress);
  };
  return {
    AquaAddressRow: nothing,
    AquaButton: { primary: textButton, secondary: textButton },
    AquaListItem: ({ title, titleTrailing }: { title: string; titleTrailing?: string }) => {
      mockRendered.push(`${title}:${titleTrailing ?? ''}`);
      return createElement(Text, { testID: `item-${title}` }, titleTrailing);
    },
    AquaSkeleton: { Group: nothing, Circle: nothing, Text: nothing },
    AquaText: {
      caption1: ({ text }: { text: string }) => {
        mockRendered.push(`text:${text}`);
        return createElement(Text, null, text);
      },
    },
    AquaTopAppBar: ({
      onBackPressed,
      onClose,
    }: {
      onBackPressed: () => void;
      onClose: () => void;
    }) => createElement(View, null, [button('back', onBackPressed), button('close', onClose)]),
    AquaModalSheet: ({
      title,
      onClose,
      primaryButtonText,
      onPrimaryButtonPress,
      secondaryButtonText,
      onSecondaryButtonPress,
    }: {
      title: string;
      onClose: () => void;
      primaryButtonText: string;
      onPrimaryButtonPress: () => void;
      secondaryButtonText?: string;
      onSecondaryButtonPress?: () => void;
    }) =>
      createElement(View, { testID: title }, [
        button(`${title}-close`, onClose),
        button(`${title}-primary`, onPrimaryButtonPress, primaryButtonText),
        secondaryButtonText
          ? button(`${title}-secondary`, onSecondaryButtonPress, secondaryButtonText)
          : null,
      ]),
    useAquaToast: () => ({ showToast: jest.fn() }),
  };
});
jest.mock('../../src/components/Icon', () => ({
  AquaIcon: new Proxy({}, { get: () => () => null }),
}));
jest.mock('../../src/components/Icon/AquaAssetIcon', () => ({ AquaAssetIcon: () => null }));
jest.mock('../../src/assets/pokerchip.svg', () => () => null);
jest.mock('../../src/hooks', () => ({ useLaunchUrl: () => jest.fn() }));
jest.mock('../../src/services', () => ({
  useApp: () => ({ currentWallet: { id: 'wallet' } }),
  useErrorMessage: () => ({
    formatError: () => 'error',
    formatErrorDetail: () => undefined,
  }),
  useExchangeRate: () => ({ rate: null, satoshiToFiat: () => 0 }),
  FeatureFlagKeys: { bitcoinChipSweepEnabled: 'bitcoinChipSweepEnabled' },
  useFeatureFlags: () => ({ flags: mockFlags }),
  useTranslation: () => ({
    t: (key: string, values?: object) => (values ? `${key} ${JSON.stringify(values)}` : key),
  }),
  useUtils: () => ({
    format: {
      crypto: (amount: number, ...rest: unknown[]) => {
        mockCryptoCalls.push([amount, ...rest]);
        return `${amount} sats`;
      },
      fiat: () => '',
    },
  }),
}));
jest.mock('../../src/contexts', () => {
  const actual = jest.requireActual('../../src/contexts/SweepKeyContext');
  return { SweepKeyProvider: actual.SweepKeyProvider, useSweepKey: actual.useSweepKey };
});
// The real balance hook runs, with only the explorer read stubbed beneath it.
jest.mock('../../src/services/pokerchip', () => ({
  useChipBalance: jest.requireActual('../../src/services/pokerchip/hooks/useChipBalance')
    .useChipBalance,
  useChipSweepReadiness: () => mockBlocker,
}));
jest.mock('../../src/services/pokerchip/ChipService', () => ({
  chipService: { readChip: jest.fn() },
}));
jest.mock('../../src/services/settings/hooks', () => ({
  useWalletSettings: () => ({ blockExplorer: 'mempool' }),
}));
jest.mock('../../src/theme/theme', () => ({
  useAquaTheme: () => ({
    theme: { colors: new Proxy({}, { get: () => '#000000' }), boxShadow: {} },
  }),
}));

const mockReadChip = chipService.readChip as jest.MockedFunction<typeof chipService.readChip>;

type Screen = Awaited<ReturnType<typeof render>>;

/** A read that stays in flight until the test settles it. */
function pendingRead() {
  let settle: (balance: ChipBalance) => void = () => undefined;
  mockReadChip.mockReturnValueOnce(
    new Promise<ChipBalance>(resolve => {
      settle = resolve;
    }),
  );
  return async (balance: ChipBalance) => {
    await act(async () => settle(balance));
  };
}

/** Back on this screen, as when the screen above it pops. */
async function focus() {
  mockFocused = true;
  await act(async () => {
    [...mockFocusEffects].forEach(effect => effect());
  });
}

let sweepKey: ReturnType<typeof useSweepKey>;
const ContextProbe = () => {
  sweepKey = useSweepKey();
  return null;
};

const balanceUnderKeyContext = () => (
  <SweepKeyProvider>
    <ContextProbe />
    <PokerchipBalanceScreen />
  </SweepKeyProvider>
);

/** Mounts the screen under the key context, as the app does, and lets its first read land. */
async function openBalance(): Promise<Screen> {
  const screen = await render(balanceUnderKeyContext());
  await act(async () => {});
  return screen;
}

/** Sweep to Wallet, then Proceed past the peel warning, which opens the key scanner. */
async function startKeyScan(screen: Screen) {
  await fireEvent.press(screen.getByTestId(`button-${SWEEP_TO_WALLET}`));
  await fireEvent.press(screen.getByTestId(`${PEEL_WARNING}-primary`));
  expect(mockNavigation.navigate).toHaveBeenLastCalledWith(Routes.QR_SCANNER, {
    source: 'chipKey',
    chipAddress: chip(10_000).address,
  });
}

/**
 * Starts a sweep the way the app does: the key scan, then back from the scanner with a key in the
 * context, which opens the sweep screen. The sweep screen takes the key, so none is left waiting.
 */
async function openSweep(screen: Screen) {
  await startKeyScan(screen);
  sweepKey.put(dummyChipKey());

  await focus();
  expect(mockNavigation.navigate).toHaveBeenLastCalledWith(Routes.POKERCHIP_SWEEP, {
    chip: chip(10_000),
  });
  sweepKey.take();
}

beforeEach(() => {
  jest.resetAllMocks();
  mockFocusEffects.clear();
  mockFocused = true;
  mockBlocker = undefined;
  mockRendered.length = 0;
  mockCryptoCalls.length = 0;
  mockFlags.bitcoinChipSweepEnabled = true;
  mockReadChip.mockResolvedValue(chip(10_000));
  // Whatever the screen opens covers it.
  mockNavigation.navigate.mockImplementation(() => {
    mockFocused = false;
  });
});

describe('PokerchipBalanceScreen before the peel', () => {
  it.each<[string, ChipSweepBlocker, string]>([
    [
      'an address AQUA cannot sweep',
      { kind: 'unsupportedAddress' },
      'bitcoinChipSweepUnsupportedAddress',
    ],
    ['Liquid sweeps unavailable', LIQUID_UNAVAILABLE, LIQUID_UNAVAILABLE_REASON],
    ['a wallet that cannot pay the fee', NEEDS_FEE_FUNDS, NEEDS_FEE_FUNDS_REASON],
  ])('says why a chip cannot be swept: %s', async (_label, blocker, reason) => {
    mockBlocker = blocker;

    const screen = await openBalance();

    expect(screen.getByText(reason)).toBeOnTheScreen();
    expect(mockRendered).not.toContain(`button:${SWEEP_TO_WALLET}`);
  });

  it('names the least the wallet must hold for the fee, in the fee asset with its ticker', async () => {
    mockBlocker = NEEDS_FEE_FUNDS;

    await openBalance();

    expect(mockCryptoCalls).toContainEqual([44, lbtcAsset, undefined, { withTicker: true }]);
  });

  it('gives the button back once the blocker clears', async () => {
    mockBlocker = LIQUID_UNAVAILABLE;
    const screen = await openBalance();
    expect(screen.queryByTestId(`button-${SWEEP_TO_WALLET}`)).toBeNull();

    mockBlocker = undefined;
    await screen.rerender(balanceUnderKeyContext());

    expect(screen.queryByText(LIQUID_UNAVAILABLE_REASON)).toBeNull();
    expect(screen.getByTestId(`button-${SWEEP_TO_WALLET}`)).toBeOnTheScreen();
  });

  it('closes the peel warning when a blocker appears while it is open', async () => {
    const screen = await openBalance();
    await fireEvent.press(screen.getByTestId(`button-${SWEEP_TO_WALLET}`));
    expect(screen.getByTestId(PEEL_WARNING)).toBeOnTheScreen();

    mockBlocker = LIQUID_UNAVAILABLE;
    await screen.rerender(balanceUnderKeyContext());

    expect(screen.queryByTestId(PEEL_WARNING)).toBeNull();
    expect(screen.queryByTestId(`${PEEL_WARNING}-primary`)).toBeNull();
    expect(screen.getByText(LIQUID_UNAVAILABLE_REASON)).toBeOnTheScreen();
  });

  it.each<[string, () => void]>([
    [
      'the experimental flag is off',
      () => {
        mockFlags.bitcoinChipSweepEnabled = false;
      },
    ],
    ['the chip is empty', () => mockReadChip.mockResolvedValue(chip(0))],
  ])('says nothing about the sweep when none is offered: %s', async (_label, setUp) => {
    mockBlocker = LIQUID_UNAVAILABLE;
    setUp();

    await openBalance();

    expect(mockRendered.filter(line => line.startsWith('text:'))).toEqual([]);
  });

  it('offers the sweep for a Liquid chip AQUA can sweep', async () => {
    mockReadChip.mockResolvedValue(liquidChip(100_000_000));

    const screen = await openBalance();

    expect(screen.getByTestId(`button-${SWEEP_TO_WALLET}`)).toBeOnTheScreen();
  });

  it('warns before the peel when the sweep leaves funds behind', async () => {
    mockReadChip.mockResolvedValue({ ...chip(10_000), otherOutputs: 1 });

    const screen = await openBalance();

    expect(screen.getByText(LEAVES_FUNDS)).toBeOnTheScreen();
    expect(screen.getByTestId(`button-${SWEEP_TO_WALLET}`)).toBeOnTheScreen();
  });

  it.each<[string, number, ChipSweepBlocker | undefined]>([
    ['the sweep leaves nothing behind', 0, undefined],
    ['no sweep is offered', 1, LIQUID_UNAVAILABLE],
  ])('does not warn about funds left behind when %s', async (_label, otherOutputs, blocker) => {
    mockBlocker = blocker;
    mockReadChip.mockResolvedValue({ ...chip(10_000), otherOutputs });

    await openBalance();

    expect(mockRendered).not.toContain(`text:${LEAVES_FUNDS}`);
  });
});

// A sweep the user backed out of may still land, and the amount this screen holds predates it.
describe('PokerchipBalanceScreen back from a sweep', () => {
  it('reads the chip again, and only after the sweep was opened', async () => {
    const screen = await openBalance();
    await openSweep(screen);
    // The return from the scanner that opened the sweep read nothing.
    expect(mockReadChip).toHaveBeenCalledTimes(1);

    await focus();

    expect(mockReadChip).toHaveBeenCalledTimes(2);
    expect(mockReadChip).toHaveBeenLastCalledWith(CHIP_ADDRESS);
  });

  it('reads nothing when the scanner is closed without a key', async () => {
    const screen = await openBalance();
    await startKeyScan(screen);

    await focus();

    expect(mockReadChip).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId(`button-${SWEEP_TO_WALLET}`)).toBeOnTheScreen();
  });

  it('never shows the old amount, nor the sweep button, while the chip is read again', async () => {
    const screen = await openBalance();
    await openSweep(screen);
    const settle = pendingRead();
    const renderedBefore = mockRendered.length;

    await focus();

    // Every render since the return counts, not just the last one.
    const sinceReturn = mockRendered.slice(renderedBefore);
    expect(sinceReturn).not.toContain('balance:10000 sats');
    expect(sinceReturn).not.toContain(`button:${SWEEP_TO_WALLET}`);
    expect(screen.queryByTestId('item-balance')).toBeNull();
    expect(screen.queryByTestId(`button-${SWEEP_TO_WALLET}`)).toBeNull();

    // The sweep never reached the network: the chip still holds its coins and can be swept.
    await settle(chip(10_000));

    expect(screen.getByTestId('item-balance')).toHaveTextContent('10000 sats');
    expect(screen.getByTestId(`button-${SWEEP_TO_WALLET}`)).toBeOnTheScreen();
  });

  it('offers no sweep once the chip reads empty: its coins are already on their way', async () => {
    const screen = await openBalance();
    await openSweep(screen);
    mockReadChip.mockResolvedValueOnce(chip(0));

    await focus();

    expect(screen.getByTestId('item-balance')).toHaveTextContent('0 sats');
    expect(screen.queryByTestId(`button-${SWEEP_TO_WALLET}`)).toBeNull();
  });

  it('leaves the error with its Try Again, and no sweep, when the explorer is down', async () => {
    const screen = await openBalance();
    await openSweep(screen);
    mockReadChip.mockRejectedValueOnce(new EsploraUnavailableError('Network request failed'));

    await focus();

    expect(screen.getByTestId(`${BALANCE_ERROR}-primary`)).toHaveTextContent('tryAgain');
    expect(screen.queryByTestId(`button-${SWEEP_TO_WALLET}`)).toBeNull();

    mockReadChip.mockResolvedValueOnce(chip(0));
    await act(async () => {
      await fireEvent.press(screen.getByTestId(`${BALANCE_ERROR}-primary`));
    });

    expect(mockReadChip).toHaveBeenCalledTimes(3);
    expect(screen.queryByTestId(BALANCE_ERROR)).toBeNull();
    expect(screen.queryByTestId(`button-${SWEEP_TO_WALLET}`)).toBeNull();
  });

  it('opens the sweep for a waiting key only once the new read is in, with that chip', async () => {
    const screen = await openBalance();
    await openSweep(screen);
    const navigations = mockNavigation.navigate.mock.calls.length;
    const key = dummyChipKey();
    sweepKey.put(key);
    const settle = pendingRead();

    await focus();

    expect(mockNavigation.navigate).toHaveBeenCalledTimes(navigations);
    // The read in flight may still find coins to sweep, so the key waits for it, intact.
    expect(sweepKey.has()).toBe(true);
    expect(isZeroed(key)).toBe(false);

    const fresh = chip(9_000);
    await settle(fresh);

    expect(mockNavigation.navigate).toHaveBeenCalledTimes(navigations + 1);
    expect(mockNavigation.navigate).toHaveBeenLastCalledWith(Routes.POKERCHIP_SWEEP, {
      chip: fresh,
    });
  });
});

// Only the sweep screen takes a key out of the context, so one it never gets would stay there.
describe('PokerchipBalanceScreen with a key it will not sweep', () => {
  it.each([
    ['the chip reads empty', () => mockReadChip.mockResolvedValueOnce(chip(0))],
    [
      'the explorer cannot be reached',
      () => mockReadChip.mockRejectedValueOnce(new EsploraUnavailableError('HTTP 502')),
    ],
    [
      'the wallet can no longer pay the fee',
      () => {
        mockBlocker = NEEDS_FEE_FUNDS;
      },
    ],
  ])('zeroes it when, back from the sweep, %s', async (_label, change) => {
    const screen = await openBalance();
    await openSweep(screen);
    const navigations = mockNavigation.navigate.mock.calls.length;
    const key = dummyChipKey();
    sweepKey.put(key);
    change();

    await focus();

    expect(isZeroed(key)).toBe(true);
    expect(sweepKey.has()).toBe(false);
    expect(mockNavigation.navigate).toHaveBeenCalledTimes(navigations);
  });

  it('zeroes it when the sweep was switched off while the key was scanned', async () => {
    const screen = await openBalance();
    await startKeyScan(screen);
    // A flag change re-renders the screen, as the feature-flag hook does in the app.
    mockFlags.bitcoinChipSweepEnabled = false;
    await screen.rerender(balanceUnderKeyContext());
    const key = dummyChipKey();
    sweepKey.put(key);

    await focus();

    expect(isZeroed(key)).toBe(true);
    expect(sweepKey.has()).toBe(false);
    expect(mockNavigation.navigate).not.toHaveBeenCalledWith(
      Routes.POKERCHIP_SWEEP,
      expect.anything(),
    );
  });
});
