import { act, renderHook, waitFor } from '@testing-library/react-native';
import { useCrossChainReceive } from '../../src/services/swap/hooks/useCrossChainReceive';
import type { UseSwapResult } from '../../src/services/swap/hooks/useSwap';
import { ServiceType } from '../../src/services/swap/types';
import { Asset, AssetId } from '../../src/services/wallet/types';
import { Routes } from '../../src/navigation/types';

const mockResolveProvider = jest.fn();
const mockGetQuote = jest.fn<Promise<unknown>, Parameters<UseSwapResult['getQuote']>>();
const mockCreateOrder = jest.fn();
const mockExecuteSwap = jest.fn();
const mockUpdatePendingOrder = jest.fn();
const mockDiscardCrossChainOrder = jest.fn();
const mockGetReceiveAddress = jest.fn();
const mockNavigate = jest.fn();
const mockReplace = jest.fn();
const mockNavigation = { navigate: mockNavigate, replace: mockReplace };

jest.mock('../../src/services/swap/hooks/useSwap', () => ({
  useSwap: () => ({
    getQuote: mockGetQuote,
    createOrder: mockCreateOrder,
    executeSwap: mockExecuteSwap,
    updatePendingOrder: mockUpdatePendingOrder,
    discardCrossChainOrder: mockDiscardCrossChainOrder,
    resolveCrossChainProvider: mockResolveProvider,
  }),
}));

jest.mock('../../src/navigation', () => ({
  useAppNavigation: () => mockNavigation,
  Routes: jest.requireActual('../../src/navigation/types').Routes,
}));

jest.mock('../../src/services/wallet/hooks/useWallet', () => ({
  useWallet: () => ({ getReceiveAddress: mockGetReceiveAddress }),
}));

// Reference-stable, like the real useCallback/useMemo-backed hooks — an unstable
// identity here would retrigger the flow effect on every render.
const mockErrorMessage = {
  formatError: (error: unknown) => (error instanceof Error ? error.message : 'unknown error'),
  formatErrorDetail: (_error: unknown) => undefined,
};

jest.mock('../../src/services/errors/useErrorMessage', () => ({
  useErrorMessage: () => mockErrorMessage,
}));

const ALT_ASSET = Asset.fromId(AssetId.USDT_ETH);
const LIMITS = { minAmount: 100, maxAmount: 100_000 };
const AMOUNT = 150_000_000;
const SETTLE_ADDRESS = 'lq1settle';

/** Per-provider fixtures so a switch is observable across every field. */
const FIXTURES = {
  [ServiceType.CHANGELLY]: {
    depositAddress: '0xCHANGELLY',
    orderId: 'changelly-order-1',
    feePercent: 0.4,
    minAmount: 100,
    maxAmount: 1000,
    networkFee: 11,
    expiresAt: 1_000,
  },
  [ServiceType.SIDESHIFT]: {
    depositAddress: '0xSIDESHIFT',
    orderId: 'sideshift-order-1',
    feePercent: 1,
    minAmount: 200,
    maxAmount: 2000,
    networkFee: 22,
    expiresAt: 2_000,
  },
} as const;

type SupportedProvider = keyof typeof FIXTURES;

/** Whichever provider was last passed to resolveCrossChainProvider serves the calls. */
let activeProvider: SupportedProvider = ServiceType.CHANGELLY;

interface Deferred {
  promise: Promise<void>;
  resolve: () => void;
}

const deferred = (): Deferred => {
  let resolve!: () => void;
  const promise = new Promise<void>(r => {
    resolve = r;
  });
  return { promise, resolve };
};

/** Providers whose executeSwap blocks until the test releases them. */
let executeGates: Partial<Record<SupportedProvider, Deferred>> = {};

interface FlowProps {
  serviceType?: ServiceType;
  amount?: number;
}

const renderReceive = async (props: FlowProps) => {
  const seen: ReturnType<typeof useCrossChainReceive>[] = [];

  const view = await renderHook(
    (current: FlowProps) => {
      const value = useCrossChainReceive({
        asset: ALT_ASSET,
        serviceType: current.serviceType,
        amount: current.amount,
        // Fresh object per render — an unstable dependency used to restart the flow.
        limits: { ...LIMITS },
      });
      seen.push(value);
      return value;
    },
    { initialProps: props },
  );

  return { ...view, seen };
};

beforeEach(() => {
  jest.clearAllMocks();
  executeGates = {};
  activeProvider = ServiceType.CHANGELLY;

  // Mirrors the real providers: only Changelly needs an amount up front.
  mockResolveProvider.mockImplementation(async (serviceType: SupportedProvider) => {
    activeProvider = serviceType;
    return { serviceType, needsAmountForReceive: serviceType === ServiceType.CHANGELLY };
  });

  mockGetReceiveAddress.mockResolvedValue({ address: SETTLE_ADDRESS });

  mockGetQuote.mockImplementation(async () => {
    const fixture = FIXTURES[activeProvider];
    return {
      id: `quote-${activeProvider}`,
      minAmount: fixture.minAmount,
      maxAmount: fixture.maxAmount,
      networkFee: fixture.networkFee,
      providerData: { feePercent: fixture.feePercent },
    };
  });

  mockCreateOrder.mockImplementation(async () => ({ id: `order-${activeProvider}` }));

  mockExecuteSwap.mockImplementation(async () => {
    const provider = activeProvider;
    const fixture = FIXTURES[provider];
    await executeGates[provider]?.promise;
    return {
      id: `order-${provider}`,
      serviceOrderId: fixture.orderId,
      depositAddress: fixture.depositAddress,
      expiresAt: fixture.expiresAt,
      quote: { networkFee: fixture.networkFee },
    };
  });
});

const expectShowing = (
  result: { current: ReturnType<typeof useCrossChainReceive> },
  provider: SupportedProvider,
) => {
  expect(result.current.state).toBe('showQR');
  expect(result.current.order).toEqual({ serviceType: provider, ...FIXTURES[provider] });
};

describe('useCrossChainReceive', () => {
  it('waits without creating an order until a provider is selected', async () => {
    const { result } = await renderReceive({});
    // Let pending microtasks and React updates surface an unwanted provider resolution.
    await act(async () => {});

    expect(result.current.state).toBe('resolving');
    expect(mockResolveProvider).not.toHaveBeenCalled();
    expect(mockCreateOrder).not.toHaveBeenCalled();
  });

  it('sends Changelly to Set Amount instead of ordering without an amount', async () => {
    const { result } = await renderReceive({ serviceType: ServiceType.CHANGELLY });
    await waitFor(() => expect(mockReplace).toHaveBeenCalled());

    expect(mockGetQuote).not.toHaveBeenCalled();
    expect(mockCreateOrder).not.toHaveBeenCalled();
    // Replaces the entry screen so Back from the QR lands on Set Amount, not on a
    // stale amount-less receive screen.
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith(Routes.RECEIVE_AMOUNT, {
      assetId: AssetId.USDT_ETH,
      minAmount: LIMITS.minAmount,
      maxAmount: LIMITS.maxAmount,
      isAmountCompulsory: true,
    });
    // No order is in flight, so the screen must not be left claiming to create one.
    expect(result.current.state).toBe('resolving');
  });

  it('orders directly for SideShift, quoting alt-USDt in and L-USDt out', async () => {
    const { result } = await renderReceive({ serviceType: ServiceType.SIDESHIFT });
    await waitFor(() => expectShowing(result, ServiceType.SIDESHIFT));

    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
    const [{ sendAsset, receiveAsset, sendAmount }] = mockGetQuote.mock.calls[0];
    expect(sendAsset.id).toBe(AssetId.USDT_ETH);
    expect(receiveAsset.id).toBe(AssetId.USDT_LIQUID);
    expect(sendAmount).toBe(0);
    expect(mockUpdatePendingOrder).toHaveBeenCalledWith({ settleAddress: SETTLE_ADDRESS });
    expect(mockDiscardCrossChainOrder).not.toHaveBeenCalled();
  });

  it('recreates every provider-dependent field when the provider changes', async () => {
    const { result, rerender } = await renderReceive({
      serviceType: ServiceType.CHANGELLY,
      amount: AMOUNT,
    });
    await waitFor(() => expectShowing(result, ServiceType.CHANGELLY));

    // Chosen before Set Amount: the entered amount is what gets quoted, with no redirect.
    expect(mockReplace).not.toHaveBeenCalled();
    expect(mockGetQuote).toHaveBeenCalledWith(expect.objectContaining({ sendAmount: AMOUNT }));
    expect(mockCreateOrder).toHaveBeenCalledTimes(1);

    await rerender({ serviceType: ServiceType.SIDESHIFT, amount: AMOUNT });
    await waitFor(() => expectShowing(result, ServiceType.SIDESHIFT));

    expect(mockResolveProvider).toHaveBeenLastCalledWith(ServiceType.SIDESHIFT);
    expect(mockCreateOrder).toHaveBeenCalledTimes(2);
  });

  it('clears the old provider while switching and discards its late order', async () => {
    executeGates[ServiceType.CHANGELLY] = deferred();
    executeGates[ServiceType.SIDESHIFT] = deferred();

    const { result, rerender, seen } = await renderReceive({
      serviceType: ServiceType.CHANGELLY,
      amount: AMOUNT,
    });
    await waitFor(() => expect(result.current.state).toBe('creatingOrder'));

    const rendersBeforeSwitch = seen.length;
    await rerender({ serviceType: ServiceType.SIDESHIFT, amount: AMOUNT });

    // Runs are serialised, so Changelly's is still queued ahead of SideShift's. Releasing
    // it must not put its deposit address on screen, not even for one render.
    await act(async () => {
      executeGates[ServiceType.CHANGELLY]?.resolve();
    });

    // SideShift can only resolve once Changelly's run has finished, so this proves the
    // queue cleared the leak window instead of letting the check below pass vacuously.
    await waitFor(() =>
      expect(mockResolveProvider).toHaveBeenLastCalledWith(ServiceType.SIDESHIFT),
    );

    expect(
      seen
        .slice(rendersBeforeSwitch)
        .filter(
          value => value.order?.depositAddress === FIXTURES[ServiceType.CHANGELLY].depositAddress,
        ),
    ).toHaveLength(0);

    expect(mockDiscardCrossChainOrder).toHaveBeenCalledTimes(1);
    expect(mockDiscardCrossChainOrder).toHaveBeenCalledWith(
      expect.objectContaining({ serviceOrderId: FIXTURES[ServiceType.CHANGELLY].orderId }),
      ServiceType.CHANGELLY,
    );

    await act(async () => {
      executeGates[ServiceType.SIDESHIFT]?.resolve();
    });

    await waitFor(() => expectShowing(result, ServiceType.SIDESHIFT));

    // Only the abandoned run cleans up — the order on screen must survive.
    expect(mockDiscardCrossChainOrder).toHaveBeenCalledTimes(1);
  });

  it('discards an order the provider returned without a deposit address', async () => {
    mockExecuteSwap.mockResolvedValueOnce({
      id: 'order-sideshift',
      serviceOrderId: FIXTURES[ServiceType.SIDESHIFT].orderId,
    });

    const { result } = await renderReceive({ serviceType: ServiceType.SIDESHIFT });
    await waitFor(() => expect(result.current.state).toBe('error'));

    // Persisted and polled by executeSwap, but unfundable — it must not outlive the flow.
    expect(mockDiscardCrossChainOrder).toHaveBeenCalledTimes(1);
    expect(mockDiscardCrossChainOrder).toHaveBeenCalledWith(
      expect.objectContaining({ serviceOrderId: FIXTURES[ServiceType.SIDESHIFT].orderId }),
      ServiceType.SIDESHIFT,
    );
    expect(result.current.errorMessage).toBe('No deposit address received from provider');
    expect(result.current.order).toBeNull();
  });

  it('surfaces a provider failure as the error state', async () => {
    mockExecuteSwap.mockRejectedValueOnce(new Error('provider exploded'));

    const { result } = await renderReceive({ serviceType: ServiceType.SIDESHIFT });
    await waitFor(() => expect(result.current.state).toBe('error'));

    expect(result.current.errorMessage).toBe('provider exploded');
    expect(result.current.order).toBeNull();
  });
});
