import { renderHook, waitFor } from '@testing-library/react-native';
import { useCrossChainSend } from '../../src/services/swap/hooks/useCrossChainSend';
import { SwapProviderErrorCode } from '../../src/services/swap/errors';
import { ServiceType } from '../../src/services/swap/types';
import { walletService } from '../../src/services/wallet/WalletService';
import { Asset, AssetId } from '../../src/services/wallet/types';
import { altUsdtAddress } from '../kit/vectors/addresses';

jest.mock('../../src/services/wallet/WalletService', () => ({
  walletService: { getBalance: jest.fn() },
}));

const mockGetQuote = jest.fn();
const mockCreateOrder = jest.fn();
const mockExecuteSwap = jest.fn();
const mockSwap = {
  getQuote: mockGetQuote,
  createOrder: mockCreateOrder,
  executeSwap: mockExecuteSwap,
  updatePendingOrder: jest.fn(),
  resolveCrossChainProvider: jest.fn(),
  resolveCrossChainProviderAuto: jest.fn(async () => ({
    serviceType: ServiceType.SIDESHIFT,
    needsAmountForReceive: false,
  })),
};
jest.mock('../../src/services/swap/hooks/useSwap', () => ({ useSwap: () => mockSwap }));

const mockWallet = { getReceiveAddress: jest.fn(async () => ({ address: 'lq1refund' })) };
jest.mock('../../src/services/wallet/hooks/useWallet', () => ({ useWallet: () => mockWallet }));

// The localized copy is covered by SwapProviderError; here the code is what tells the guards apart.
const mockErrorMessage = {
  formatErrorWithDetail: (error: { code?: string }) => error.code ?? 'unexpected',
};
jest.mock('../../src/services/errors/useErrorMessage', () => ({
  useErrorMessage: () => mockErrorMessage,
}));

const getBalanceMock = walletService.getBalance as jest.Mock;

const USDT = 100_000_000;
const SETTLE_AMOUNT = 38 * USDT;
const DEPOSIT_AMOUNT = 39 * USDT;
const DELIVER_ASSET = Asset.fromId(AssetId.USDT_TRX);

const quote = (limits: { minAmount: number; maxAmount: number }) => ({
  sendAsset: Asset.fromId(AssetId.USDT_LIQUID),
  sendAmount: DEPOSIT_AMOUNT,
  receiveAmount: SETTLE_AMOUNT,
  serviceFee: DEPOSIT_AMOUNT - SETTLE_AMOUNT,
  ...limits,
});

const renderSend = async () =>
  await renderHook(() =>
    useCrossChainSend({
      deliverAsset: DELIVER_ASSET,
      amount: SETTLE_AMOUNT,
      recipientAddress: altUsdtAddress('tron'),
    }),
  );

describe('useCrossChainSend deposit guard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCreateOrder.mockResolvedValue({ id: 'order-1' });
    mockExecuteSwap.mockResolvedValue({ id: 'order-1', depositAddress: 'lq1deposit' });
  });

  it('reports insufficient funds and creates no order when the deposit exceeds the spendable balance', async () => {
    getBalanceMock.mockReturnValue({ spendable: DEPOSIT_AMOUNT - 1 });
    mockGetQuote.mockResolvedValue(quote({ minAmount: USDT, maxAmount: 1_000 * USDT }));

    const { result } = await renderSend();

    await waitFor(() => expect(result.current.state).toBe('insufficientFunds'));
    expect(mockCreateOrder).not.toHaveBeenCalled();
  });

  it.each([
    [
      'the deposit is below the provider minimum',
      1_000 * USDT,
      { minAmount: 50 * USDT, maxAmount: 1_000 * USDT },
      SwapProviderErrorCode.BELOW_MINIMUM,
    ],
    [
      'the deposit is above the provider maximum',
      1_000 * USDT,
      { minAmount: USDT, maxAmount: 20 * USDT },
      SwapProviderErrorCode.ABOVE_MAXIMUM,
    ],
  ])('creates no order when %s', async (_label, spendable, limits, code) => {
    getBalanceMock.mockReturnValue({ spendable });
    mockGetQuote.mockResolvedValue(quote(limits));

    const { result } = await renderSend();

    await waitFor(() => expect(result.current.state).toBe('error'));
    expect(result.current.errorMessage).toBe(code);
    expect(mockCreateOrder).not.toHaveBeenCalled();
    expect(mockExecuteSwap).not.toHaveBeenCalled();
  });

  it('creates no order before the L-USDt balance is known', async () => {
    getBalanceMock.mockReturnValue(undefined);
    mockGetQuote.mockResolvedValue(quote({ minAmount: USDT, maxAmount: 1_000 * USDT }));

    const { result } = await renderSend();

    await waitFor(() => expect(result.current.state).toBe('error'));
    expect(result.current.errorMessage).toBe(SwapProviderErrorCode.SWAP_INSUFFICIENT_FUNDS);
    expect(mockCreateOrder).not.toHaveBeenCalled();
  });

  it('creates the order when the deposit is fundable and within range', async () => {
    getBalanceMock.mockReturnValue({ spendable: DEPOSIT_AMOUNT });
    mockGetQuote.mockResolvedValue(quote({ minAmount: USDT, maxAmount: 1_000 * USDT }));

    const { result } = await renderSend();

    await waitFor(() => expect(result.current.state).toBe('ready'));
    expect(result.current.depositAmount).toBe(DEPOSIT_AMOUNT);
    expect(mockExecuteSwap).toHaveBeenCalledWith('order-1');
  });
});
