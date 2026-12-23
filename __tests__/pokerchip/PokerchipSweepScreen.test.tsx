import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';

import { chip, dummyChipKey, isZeroed, liquidChip, rates } from './chip.helper';
import type { SendFeeSectionProps } from '../../src/components/send/SendFeeSection';
import { SweepKeyProvider, useSweepKey } from '../../src/contexts';
import { Routes } from '../../src/navigation/types';
import { PokerchipSweepScreen } from '../../src/screens/pokerchip/PokerchipSweepScreen';
import { EsploraBroadcastRejectedError } from '../../src/services/esplora/esploraErrors';
import type { FeeQuoteState } from '../../src/services/fee/hooks/useFeeQuote';
import { applyFeeChoice } from '../../src/services/fee/sendFee';
import { chipService } from '../../src/services/pokerchip/ChipService';
import type { ChipBalance } from '../../src/services/pokerchip/ChipService';
import {
  ChipSweepFeeRaisedError,
  ChipSweepInsufficientFeeError,
} from '../../src/services/pokerchip/chipErrors';
import { buildChipSweep } from '../../src/services/pokerchip/chipSweepBuild';
import type { ChipSweepBuild } from '../../src/services/pokerchip/chipSweepBuild';
import { chosenFeeState, sweepFeeQuote } from '../../src/services/pokerchip/chipSweepFee';
import type { ChipSweepFeeState } from '../../src/services/pokerchip/chipSweepFee';
import { AssetId } from '../../src/services/wallet/types';
import { lbtcAsset } from '../utils/mocks.helper';

type BeforeRemoveListener = (event: { preventDefault: () => void }) => void;

const mockGoBack = jest.fn();
const mockNavigate = jest.fn();
const mockPopTo = jest.fn();
const mockPopToTop = jest.fn();
const mockSetOptions = jest.fn();
const mockBeforeRemoveListeners = new Set<BeforeRemoveListener>();
const mockGetReceiveAddress = jest.fn();
const mockSelectFeeChoice = jest.fn();
const mockRetry = jest.fn();
const mockErrorText = 'error';
const mockFormatted: unknown[] = [];
const mockSummaries: { amountCrypto: string; amountFiat: string }[] = [];
const mockFeeParams: unknown[] = [];
let mockRouteChip: ChipBalance = chip(10_000);
let mockRate: number | null = null;
let mockWallet: { id: string; name: string } | undefined;
let mockFee: ChipSweepFeeState;
let mockSendFee: SendFeeSectionProps | undefined;

jest.mock('../../src/navigation', () => ({
  Routes: jest.requireActual('../../src/navigation/types').Routes,
  CONFIRMATION_SLIDER_OPTIONS: { gestureEnabled: false },
  useAppNavigation: () => ({
    goBack: mockGoBack,
    navigate: mockNavigate,
    popTo: mockPopTo,
    popToTop: mockPopToTop,
    setOptions: mockSetOptions,
    addListener: (name: string, listener: BeforeRemoveListener) => {
      if (name !== 'beforeRemove') return () => undefined;
      mockBeforeRemoveListeners.add(listener);
      return () => mockBeforeRemoveListeners.delete(listener);
    },
  }),
}));
// Ships ESM that jest's transformIgnorePatterns does not cover.
jest.mock('@react-navigation/native', () => ({
  useRoute: () => ({ params: { chip: mockRouteChip } }),
}));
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
jest.mock('../../src/components/Card/AquaCard', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { createElement } = require('react');
  const { View } = require('react-native');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return {
    AquaCard: {
      surface: ({ children }: { children: React.ReactNode }) => createElement(View, null, children),
    },
  };
});
jest.mock('../../src/components/ListItem/AquaListItem', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { createElement } = require('react');
  const { Text, TouchableOpacity } = require('react-native');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return {
    AquaListItem: ({
      title,
      titleTrailing,
      subtitle,
      onTap,
    }: {
      title: string;
      titleTrailing?: string;
      subtitle?: string;
      onTap?: () => void;
    }) =>
      createElement(
        TouchableOpacity,
        { testID: `item-${title}`, onPress: onTap, disabled: !onTap },
        createElement(Text, null, title),
        titleTrailing ? createElement(Text, null, titleTrailing) : null,
        subtitle ? createElement(Text, null, subtitle) : null,
      ),
  };
});
// The design-system barrel pulls in untransformed native libraries, so it is stubbed down to plain
// RN primitives. The top bar keeps its real defaults (both buttons shown, close falling back to
// popToTop); the sheet keeps its buttons and its close. A skeleton says its size, and a caption
// keeps its colour.
jest.mock('../../src/components', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { createElement } = require('react');
  const { Text, TouchableOpacity, View } = require('react-native');
  const { AquaCard } = require('../../src/components/Card/AquaCard');
  const { AquaListItem } = require('../../src/components/ListItem/AquaListItem');
  /* eslint-enable @typescript-eslint/no-require-imports */
  const button = (testID: string, onPress?: () => void, label?: string) =>
    createElement(
      TouchableOpacity,
      { key: testID, testID, onPress },
      label ? createElement(Text, null, label) : null,
    );
  return {
    AquaCard,
    AquaListItem,
    AquaSkeleton: {
      Box: ({
        width,
        height,
        borderRadius,
      }: {
        width: string;
        height: number;
        borderRadius: number;
      }) => createElement(Text, null, `skeleton ${width}x${height} r${borderRadius}`),
    },
    AquaText: new Proxy(
      {},
      {
        get:
          () =>
          ({ text, color }: { text: string; color?: string }) =>
            createElement(Text, { style: { color } }, text),
      },
    ),
    AquaTopAppBar: ({
      showBackButton = true,
      showCloseButton = true,
      onBackPressed,
      onClose,
    }: {
      showBackButton?: boolean;
      showCloseButton?: boolean;
      onBackPressed?: () => void;
      onClose?: () => void;
    }) =>
      createElement(View, null, [
        showBackButton ? button('back', onBackPressed) : null,
        showCloseButton ? button('close', onClose ?? mockPopToTop) : null,
      ]),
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
  };
});
jest.mock('../../src/components/Icon', () => ({
  AquaIcon: new Proxy({}, { get: () => () => null }),
}));
jest.mock('../../src/components/send/ConfirmationSlider', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { createElement } = require('react');
  const { TouchableOpacity } = require('react-native');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return {
    ConfirmationSlider: ({ onConfirm, enabled }: { onConfirm: () => void; enabled: boolean }) =>
      createElement(TouchableOpacity, { testID: 'slider', onPress: onConfirm, disabled: !enabled }),
  };
});
jest.mock('../../src/components/send/SendFeeSection', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { createElement } = require('react');
  const { View } = require('react-native');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return {
    SendFeeSection: (props: SendFeeSectionProps) => {
      mockSendFee = props;
      return createElement(View, { testID: 'send-fee-section' });
    },
  };
});
jest.mock('../../src/components/Transaction/AquaTransactionSummary', () => ({
  AquaTransactionSummary: (props: { amountCrypto: string; amountFiat: string }) => {
    mockSummaries.push(props);
    return null;
  },
}));
jest.mock('../../src/contexts', () => {
  const actual = jest.requireActual('../../src/contexts/SweepKeyContext');
  return { SweepKeyProvider: actual.SweepKeyProvider, useSweepKey: actual.useSweepKey };
});
jest.mock('../../src/hooks', () => ({
  useBlockNavigation: jest.requireActual('../../src/hooks/useBlockNavigation').useBlockNavigation,
  useLaunchUrl: () => jest.fn(),
}));
jest.mock('../../src/services', () => ({
  feeForRate: (rate: number, vsize: number) => rate * vsize,
  formatFingerprint: (id: string) => id,
  useApp: () => ({ currentWallet: mockWallet }),
  useErrorMessage: () => ({
    formatError: (err: unknown) => {
      mockFormatted.push(err);
      return mockErrorText;
    },
    formatErrorDetail: () => undefined,
  }),
  useExchangeRate: () => ({ rate: mockRate, satoshiToFiat: (sats: number) => sats }),
  useTranslation: () => ({ t: (key: string) => key }),
  useUtils: () => ({
    format: {
      crypto: (
        amount: number,
        asset: { ticker: string },
        _unit?: unknown,
        options?: { withTicker?: boolean },
      ) => (options?.withTicker ? `${amount} ${asset.ticker}` : String(amount)),
      fiat: (value: number) => `fiat ${value}`,
    },
    units: { getAssetUnitLabel: () => 'BTC' },
  }),
  useWallet: () => ({ getReceiveAddress: mockGetReceiveAddress }),
}));
// The real sweep hook runs, with only the network and the signer stubbed beneath it. The fee state
// is whatever the test sets.
jest.mock('../../src/services/pokerchip', () => ({
  ChipSweepInsufficientFeeError: jest.requireActual('../../src/services/pokerchip/chipErrors')
    .ChipSweepInsufficientFeeError,
  sweepLeavesSpendable: jest.requireActual('../../src/services/pokerchip/chipSweep')
    .sweepLeavesSpendable,
  useChipSweep: jest.requireActual('../../src/services/pokerchip/hooks/useChipSweep').useChipSweep,
  useChipSweepFee: (params: unknown) => {
    mockFeeParams.push(params);
    return mockFee;
  },
  zeroChipKey: jest.requireActual('../../src/services/pokerchip/chipKey').zeroChipKey,
}));
jest.mock('../../src/services/pokerchip/ChipService', () => ({
  chipService: { broadcast: jest.fn(), isChipSwept: jest.fn() },
}));
jest.mock('../../src/services/pokerchip/chipSweepBuild', () => ({ buildChipSweep: jest.fn() }));
jest.mock('../../src/services/transactions/TransactionMetadataStorage', () => ({
  transactionMetadataStorage: { save: jest.fn() },
}));
jest.mock('../../src/services/settings/hooks', () => ({
  useWalletSettings: () => ({ blockExplorer: 'blockstream' }),
}));
jest.mock('../../src/services/settings/types', () => ({ blockExplorerTxUrl: () => 'explorer' }));
jest.mock('../../src/theme/theme', () => ({
  useAquaTheme: () => ({
    theme: {
      colors: new Proxy(
        {},
        { get: (_target, name) => (typeof name === 'string' ? name : undefined) },
      ),
    },
  }),
}));

const mockBuild = buildChipSweep as jest.MockedFunction<typeof buildChipSweep>;
const mockBroadcast = chipService.broadcast as jest.MockedFunction<typeof chipService.broadcast>;

const SWEEP_TXID = 'b'.repeat(64);
const WALLET_ID = 'deadbeef';
const DESTINATION = 'bc1qdestination';
const FAILED = 'bitcoinChipSweepFailed';
const COMPLETE = 'bitcoinChipSweepComplete';
const LIQUID_AMOUNT = 100_000_000;
const SEND_FEE_SECTION = 'send-fee-section';
const CUSTOM_FEE_ROW = 'item-sendAssetReviewScreenConfirmCustomFeeButton';
const LEAVES_DUST = 'bitcoinChipFeeLeavesDust';
const FIXED_FEE_SKELETON = 'skeleton 100%x56 r8';

const refusal = () =>
  new EsploraBroadcastRejectedError('sendrawtransaction RPC error -26: min relay fee not met');

const bitcoinFee = (
  swept: ChipBalance = chip(10_000),
  quote: Partial<FeeQuoteState> = {},
): ChipSweepFeeState => {
  const priced = sweepFeeQuote(swept, rates);
  const selectedFee = priced.options[0] ?? null;
  return chosenFeeState(swept, {
    status: 'ready',
    quote: priced,
    error: priced.error,
    feeChoice: priced.defaultChoice,
    selectedFee,
    canSend: selectedFee !== null,
    selectFeeChoice: mockSelectFeeChoice,
    retry: mockRetry,
    ...quote,
  });
};

const fixedFee = (state: Partial<ChipSweepFeeState> = {}): ChipSweepFeeState => ({
  status: 'ready',
  feeAmount: undefined,
  feeAsset: lbtcAsset,
  received: undefined,
  problem: undefined,
  retry: mockRetry,
  choice: undefined,
  ...state,
});

const SETTLED: Partial<ChipSweepFeeState> = {
  feeAmount: 47,
  received: LIQUID_AMOUNT,
};

let sweepKey: ReturnType<typeof useSweepKey>;
const ContextProbe = () => {
  sweepKey = useSweepKey();
  return null;
};

/** Whether the screen refuses a navigation action that would remove it. */
function refusesToLeave(): boolean {
  const event = { preventDefault: jest.fn() };
  mockBeforeRemoveListeners.forEach(listener => listener(event));
  return event.preventDefault.mock.calls.length > 0;
}

/**
 * Mounts the screen the way the app reaches it: the scanner has already left the key in the
 * context. `leave` takes the screen off the stack while the provider, as in the app, stays;
 * `refresh` draws the screen again, for a fee state the test has changed.
 */
async function openSweep({ withKey = true } = {}) {
  const key = dummyChipKey();
  const view = await render(
    <SweepKeyProvider>
      <ContextProbe />
    </SweepKeyProvider>,
  );
  if (withKey) await act(() => sweepKey.put(key));
  // A new element each time: React skips an update whose element is the one it drew last.
  const withScreen = () => (
    <SweepKeyProvider>
      <ContextProbe />
      <PokerchipSweepScreen />
    </SweepKeyProvider>
  );
  await view.rerender(withScreen());
  // Settles the destination address the screen fetches on mount.
  await act(async () => {});

  const refresh = async () => await view.rerender(withScreen());
  const leave = async () =>
    await view.rerender(
      <SweepKeyProvider>
        <ContextProbe />
      </SweepKeyProvider>,
    );
  return { view, key, leave, refresh };
}

const settled = () => new Promise(resolve => setImmediate(resolve));

/** Presses a control and lets the sweep it starts run to its end. */
async function press(view: Awaited<ReturnType<typeof render>>, testID: string) {
  await act(async () => {
    await fireEvent.press(view.getByTestId(testID));
    await settled();
  });
}

function customFeeParams() {
  const opened = mockNavigate.mock.calls.findLast(([route]) => route === Routes.CUSTOM_FEE);
  return opened?.[1] as {
    minFeeRate: number;
    transactionVsize: number;
    onSelectFee: (r: number) => void;
  };
}

beforeEach(() => {
  jest.resetAllMocks();
  mockBeforeRemoveListeners.clear();
  mockFormatted.length = 0;
  mockSummaries.length = 0;
  mockFeeParams.length = 0;
  mockSendFee = undefined;
  mockRouteChip = chip(10_000);
  mockRate = null;
  mockWallet = { id: WALLET_ID, name: 'Main' };
  mockFee = bitcoinFee();
  mockGetReceiveAddress.mockResolvedValue({ address: DESTINATION });
  mockBuild.mockResolvedValue({
    kind: 'signed',
    hex: 'deadbeef',
    txid: SWEEP_TXID,
    feeAmount: 220,
  });
});

describe('PokerchipSweepScreen key custody', () => {
  it('takes the key out of the context, leaving it to this screen alone', async () => {
    const { key } = await openSweep();

    expect(sweepKey.has()).toBe(false);
    expect(isZeroed(key)).toBe(false);
  });

  it('keeps the key through a failure, to sign again with it', async () => {
    mockBroadcast.mockRejectedValue(refusal());
    const { view, key } = await openSweep();

    await press(view, 'slider');

    expect(view.getByTestId(FAILED)).toBeOnTheScreen();
    expect(isZeroed(key)).toBe(false);
  });

  it.each([
    ['untouched', false],
    ['after a failure', true],
  ])('zeroes the key when the screen goes away %s', async (_label, failFirst) => {
    mockBroadcast.mockRejectedValue(refusal());
    const { view, key, leave } = await openSweep();
    if (failFirst) await press(view, 'slider');

    await leave();

    expect(isZeroed(key)).toBe(true);
  });

  it('zeroes the key as soon as the sweep succeeds, and Got it pops back to the landing', async () => {
    mockBroadcast.mockResolvedValue(SWEEP_TXID);
    const { view, key } = await openSweep();

    await press(view, 'slider');
    expect(view.getByTestId(COMPLETE)).toBeOnTheScreen();
    expect(isZeroed(key)).toBe(true);

    // navigate() would push a second landing in React Navigation 7, and Back would then loop
    // between it and the finished sweep.
    await press(view, `${COMPLETE}-primary`);
    expect(mockPopTo).toHaveBeenCalledWith(Routes.POKERCHIP);
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});

describe('PokerchipSweepScreen while a sweep is in flight', () => {
  it('offers no way out and refuses to be removed until the broadcast settles', async () => {
    let settle: (txid: string) => void = () => undefined;
    mockBroadcast.mockReturnValueOnce(
      new Promise<string>(resolve => {
        settle = resolve;
      }),
    );
    const { view } = await openSweep();
    expect(refusesToLeave()).toBe(false);

    await press(view, 'slider');

    expect(view.queryByTestId('back')).toBeNull();
    expect(view.queryByTestId('close')).toBeNull();
    expect(refusesToLeave()).toBe(true);

    await act(async () => {
      settle(SWEEP_TXID);
      await settled();
    });

    expect(view.getByTestId(COMPLETE)).toBeOnTheScreen();
    expect(refusesToLeave()).toBe(false);
    expect(mockSetOptions).not.toHaveBeenCalledWith({ gestureEnabled: true });
  });

  it('lets no fee choice change', async () => {
    mockBroadcast.mockReturnValueOnce(new Promise<string>(() => undefined));
    const { view } = await openSweep();
    await press(view, 'slider');

    await act(() => {
      mockSendFee?.onCustomFeePress?.();
      mockSendFee?.fee.selectFeeChoice({ kind: 'custom', feeRate: 3 });
    });

    expect(mockNavigate).not.toHaveBeenCalledWith(Routes.CUSTOM_FEE, expect.anything());
    expect(mockSelectFeeChoice).not.toHaveBeenCalled();
  });

  it('lets no custom fee be chosen on a nearly empty chip', async () => {
    mockRouteChip = chip(700);
    mockFee = bitcoinFee(mockRouteChip, {
      selectedFee: applyFeeChoice(sweepFeeQuote(mockRouteChip, rates), {
        kind: 'custom',
        feeRate: 1,
      }),
      canSend: true,
    });
    mockBroadcast.mockReturnValueOnce(new Promise<string>(() => undefined));
    const { view } = await openSweep();
    expect(view.getByText('110')).toBeOnTheScreen();
    await press(view, 'slider');

    await fireEvent.press(view.getByTestId(CUSTOM_FEE_ROW));

    expect(mockNavigate).not.toHaveBeenCalledWith(Routes.CUSTOM_FEE, expect.anything());
  });
});

describe('PokerchipSweepScreen confirming', () => {
  it.each<[string, ChipBalance, () => ChipSweepFeeState, number]>([
    ['the Bitcoin fee the user chose', chip(10_000), () => bitcoinFee(), 220],
    [
      'the Liquid fee quoted from the wallet',
      liquidChip(LIQUID_AMOUNT),
      () => fixedFee(SETTLED),
      47,
    ],
  ])('signs with %s', async (_label, swept, feeState, expected) => {
    mockRouteChip = swept;
    mockFee = feeState();
    mockBroadcast.mockResolvedValue(SWEEP_TXID);
    const { view, key } = await openSweep();

    await press(view, 'slider');

    expect(mockBuild).toHaveBeenCalledWith({
      chip: swept,
      key,
      destination: DESTINATION,
      walletId: WALLET_ID,
      feeAmount: expected,
    });
  });

  it('quotes the fee for the chip with its key, address and wallet, and holds it once the sweep starts', async () => {
    mockBroadcast.mockReturnValueOnce(new Promise<string>(() => undefined));
    const { view, key } = await openSweep();
    expect(mockFeeParams.at(-1)).toEqual({
      chip: mockRouteChip,
      key,
      destination: DESTINATION,
      walletId: WALLET_ID,
      frozen: false,
    });

    await press(view, 'slider');

    expect(mockFeeParams.at(-1)).toMatchObject({ frozen: true });
  });

  it.each([
    ['without a wallet to sweep into', false, true],
    ['when no key was handed over', true, false],
  ])('keeps the slider off %s', async (_label, hasWallet, withKey) => {
    if (!hasWallet) mockWallet = undefined;

    const { view } = await openSweep({ withKey });

    expect(view.getByTestId('slider')).toBeDisabled();
  });

  it('keeps the slider off, and says why, when the wallet gives no address', async () => {
    mockGetReceiveAddress.mockResolvedValue(null);

    const { view } = await openSweep();

    expect(view.getByText('bitcoinChipNoDestination')).toBeOnTheScreen();
    expect(view.getByTestId('slider')).toBeDisabled();
  });
});

describe('PokerchipSweepScreen destination', () => {
  it.each([
    ['a Bitcoin chip', chip(10_000), AssetId.BTC],
    ['a Liquid chip', liquidChip(LIQUID_AMOUNT), AssetId.USDT_LIQUID],
  ])("asks the wallet for an address on the chip's network: %s", async (_label, swept, assetId) => {
    mockRouteChip = swept;

    await openSweep();

    expect(mockGetReceiveAddress.mock.calls).toEqual([[assetId]]);
  });
});

describe('PokerchipSweepScreen summary', () => {
  it.each<[string, ChipBalance, () => ChipSweepFeeState, string]>([
    ['the chip pays its own fee', chip(10_000), () => bitcoinFee(), '9780'],
    ['the wallet pays the fee', liquidChip(LIQUID_AMOUNT), () => fixedFee(SETTLED), '100000000'],
    ['the fee is not settled yet', chip(10_000), () => fixedFee({ status: 'estimating' }), '10000'],
  ])('shows what lands in the wallet when %s', async (_label, swept, feeState, landed) => {
    mockRouteChip = swept;
    mockFee = feeState();

    await openSweep();

    expect(mockSummaries.at(-1)?.amountCrypto).toBe(landed);
  });

  it('prices no fiat for an asset without a fiat rate', async () => {
    mockRate = 1;
    mockRouteChip = liquidChip(LIQUID_AMOUNT);
    mockFee = fixedFee(SETTLED);

    await openSweep();

    expect(mockSummaries.at(-1)?.amountFiat).toBe('');
  });
});

describe('PokerchipSweepScreen fee nobody chooses', () => {
  beforeEach(() => {
    mockRouteChip = liquidChip(LIQUID_AMOUNT);
  });

  const SYNCING = 'bitcoinChipSweepSyncing';
  const ESTIMATE_CAUSE = new Error('Esplora is down');
  const everyMarker = [
    FIXED_FEE_SKELETON,
    'networkFee',
    'bitcoinChipSweepFeeFromWallet',
    SYNCING,
    mockErrorText,
    'feeEstimationFailed',
  ];

  it.each<[string, Partial<ChipSweepFeeState>, string[], string | undefined]>([
    ['is being estimated', { status: 'estimating' }, [FIXED_FEE_SKELETON], undefined],
    ['is settled', SETTLED, ['networkFee', '47 L-BTC', 'bitcoinChipSweepFeeFromWallet'], undefined],
    [
      'waits for the Liquid wallet to sync',
      { status: 'estimating', problem: { kind: 'syncing' } },
      [SYNCING],
      'textSecondary',
    ],
    [
      'cannot be paid from the wallet',
      { problem: { kind: 'insufficientFee' } },
      [mockErrorText],
      'accentDanger',
    ],
    [
      'failed to estimate',
      { problem: { kind: 'estimateFailed', cause: ESTIMATE_CAUSE } },
      ['feeEstimationFailed', mockErrorText],
      undefined,
    ],
  ])('shows a fee that %s', async (_label, state, shown, colour) => {
    mockFee = fixedFee(state);

    const { view } = await openSweep();

    shown.forEach(text => expect(view.getByText(text)).toBeOnTheScreen());
    everyMarker
      .filter(text => !shown.includes(text))
      .forEach(text => expect(view.queryByText(text)).toBeNull());
    if (colour) expect(view.getByText(shown[0])).toHaveStyle({ color: colour });
  });

  it('asks for the fee again when the failed estimate is tapped', async () => {
    mockFee = fixedFee({ problem: { kind: 'estimateFailed', cause: ESTIMATE_CAUSE } });
    const { view } = await openSweep();

    await fireEvent.press(view.getByTestId('item-feeEstimationFailed'));

    expect(mockRetry).toHaveBeenCalledTimes(1);
  });

  it('keeps the slider off until a payable fee is settled', async () => {
    mockFee = fixedFee({ status: 'estimating' });
    const { view, refresh } = await openSweep();
    expect(view.getByTestId('slider')).toBeDisabled();

    mockFee = fixedFee(SETTLED);
    await refresh();

    expect(view.getByTestId('slider')).toBeEnabled();
  });

  it('offers Close, not Change Fee, after a failed sweep whose fee nobody chooses', async () => {
    mockFee = fixedFee(SETTLED);
    mockBroadcast.mockRejectedValue(refusal());
    const { view } = await openSweep();

    await press(view, 'slider');
    expect(view.getByTestId(`${FAILED}-secondary`)).toHaveTextContent('close');

    await press(view, `${FAILED}-secondary`);
    expect(view.queryByTestId(FAILED)).toBeNull();
    expect(view.getByTestId('slider')).toBeEnabled();
  });

  it.each<[string, ChipSweepBuild, new () => Error]>([
    ['costing more than the fee shown', { kind: 'feeRaised' }, ChipSweepFeeRaisedError],
    ['a fee the wallet cannot pay', { kind: 'insufficientFee' }, ChipSweepInsufficientFeeError],
  ])('offers only Close after a sweep refused for %s', async (_label, build, expected) => {
    mockFee = fixedFee(SETTLED);
    mockBuild.mockResolvedValue(build);
    const { view } = await openSweep();

    await press(view, 'slider');
    expect(mockFormatted.at(-1)).toBeInstanceOf(expected);
    expect(view.getByTestId(`${FAILED}-primary`)).toHaveTextContent('close');
    expect(view.queryByTestId(`${FAILED}-secondary`)).toBeNull();

    await press(view, `${FAILED}-primary`);
    expect(view.queryByTestId(FAILED)).toBeNull();
    expect(mockBuild).toHaveBeenCalledTimes(1);
    expect(view.getByTestId('slider')).toBeEnabled();
  });
});

describe('PokerchipSweepScreen fee the user chooses', () => {
  it('asks for the rates again when the fee tiles ask to retry', async () => {
    await openSweep();

    mockSendFee?.onRetry();

    expect(mockRetry).toHaveBeenCalledTimes(1);
  });

  it('keeps the slider off while the quote cannot be paid', async () => {
    mockFee = bitcoinFee(chip(10_000), { canSend: false });

    const { view } = await openSweep();

    expect(view.getByTestId('slider')).toBeDisabled();
  });

  it('offers only a custom fee when no standard tier leaves anything to spend', async () => {
    mockRouteChip = chip(300);
    mockFee = bitcoinFee(mockRouteChip);

    const { view } = await openSweep();

    expect(view.getByText('bitcoinChipNoAffordableFee')).toBeOnTheScreen();
    expect(view.queryByTestId(SEND_FEE_SECTION)).toBeNull();
    await fireEvent.press(view.getByTestId(CUSTOM_FEE_ROW));
    expect(customFeeParams()).toMatchObject({ minFeeRate: rates.minimum, transactionVsize: 110 });
  });

  it('refuses a custom rate that leaves too little to spend, and says so', async () => {
    const { view } = await openSweep();
    await act(() => mockSendFee?.onCustomFeePress?.());

    await act(() => customFeeParams().onSelectFee(90));
    expect(view.getByText(LEAVES_DUST)).toBeOnTheScreen();
    expect(mockSelectFeeChoice).not.toHaveBeenCalled();

    await act(() => customFeeParams().onSelectFee(5));
    expect(view.queryByText(LEAVES_DUST)).toBeNull();
    expect(mockSelectFeeChoice).toHaveBeenCalledWith({ kind: 'custom', feeRate: 5 });
  });
});
