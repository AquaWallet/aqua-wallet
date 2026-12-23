const mockGetPairInfo = jest.fn();
const mockRequestQuote = jest.fn();
const mockCreateFixedOrder = jest.fn();
const mockGetOrderStatus = jest.fn();
jest.mock('../../src/services/swap/sideshift', () => ({
  ...jest.requireActual('../../src/services/swap/sideshift'),
  getSideShiftClient: () => ({
    getPairInfo: (...args: unknown[]) => mockGetPairInfo(...args),
    requestQuote: (...args: unknown[]) => mockRequestQuote(...args),
    createFixedOrder: (...args: unknown[]) => mockCreateFixedOrder(...args),
    getOrderStatus: (...args: unknown[]) => mockGetOrderStatus(...args),
  }),
}));
const mockEstimateFee = jest.fn();
jest.mock('../../src/services/wallet/WalletService', () => ({
  walletService: { estimateFee: (...args: unknown[]) => mockEstimateFee(...args) },
}));
jest.mock('../../src/services/appService', () => ({
  appService: { getCurrentWallet: () => ({ id: 'wA' }) },
}));

import type { NetworkService } from '../../src/services/network/NetworkService';
import { SideShiftProvider } from '../../src/services/swap/providers/SideShiftProvider';
import { SwapProviderErrorCode } from '../../src/services/swap/errors';
import { SIDESHIFT_CONFIG } from '../../src/services/swap/sideshift/SideShiftConfig';
import type { SideShiftFixedOrderResponse } from '../../src/services/swap/sideshift';
import { PEG_FEE_CONFIG } from '../../src/services/swap/sideswap/SideSwapConfig';
import { swapOrderStorage } from '../../src/services/swap/SwapOrderStorage';
import {
  SwapFlowState,
  SwapOrderStatus,
  SwapType,
  type SwapOrder,
  type SwapQuote,
} from '../../src/services/swap/types';
import { withRealDatabase } from '../kit/helpers';
import { btcAsset, usdtAsset } from '../utils/mocks.helper';

const BTC_ADDRESS = 'bc1q-own-refund';
const LIQUID_ADDRESS = 'lq1-own-settle';
const DEPOSIT_ADDRESS = 'bc1q-sideshift-deposit';

const QUOTE: SwapQuote = {
  id: 'q',
  type: SwapType.CROSS_CHAIN_SWAP,
  sendAsset: btcAsset,
  receiveAsset: usdtAsset,
  sendAmount: 100_000,
  receiveAmount: 8_274_849_500,
  exchangeRate: 82_748.495,
  networkFee: 0,
  serviceFee: 0,
  minAmount: 1_197,
  maxAmount: 71_837_358,
  expiresAt: Date.now() + 15 * 60_000,
  providerData: { sideShiftQuoteId: 'quote-1', sideShiftQuoteExpiresAt: Date.now() + 15 * 60_000 },
};

const SHIFT: SideShiftFixedOrderResponse = {
  id: 'shift-1',
  createdAt: new Date().toISOString(),
  depositCoin: 'BTC',
  depositNetwork: 'bitcoin',
  settleCoin: 'USDT',
  settleNetwork: 'liquid',
  depositAddress: DEPOSIT_ADDRESS,
  settleAddress: LIQUID_ADDRESS,
  refundAddress: BTC_ADDRESS,
  depositAmount: '0.00100000',
  settleAmount: '82.74849500',
  depositMin: '0.00100000',
  depositMax: '0.00100000',
  type: 'fixed',
  quoteId: 'quote-1',
  rate: '82748.495',
  expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
  status: 'waiting',
};

const network = (address: string) => ({
  getReceiveAddress: jest.fn(async () => ({ address })),
  createTransaction: jest.fn(async () => ({ fee: 150, transaction_vsize: 140 })),
  signTransaction: jest.fn(async (tx: object) => tx),
  sendTransaction: jest.fn(async () => ({ txhash: 'deposit-txid' })),
});

let provider: SideShiftProvider;
let bitcoin: ReturnType<typeof network>;

beforeEach(() => {
  bitcoin = network(BTC_ADDRESS);
  provider = new SideShiftProvider();
  provider.initialize(
    network(LIQUID_ADDRESS) as unknown as NetworkService,
    bitcoin as unknown as NetworkService,
  );
  mockCreateFixedOrder.mockResolvedValue(SHIFT);
  mockEstimateFee.mockResolvedValue({ fee: 150 });
  mockGetOrderStatus.mockResolvedValue({ status: 'waiting' });
});
afterEach(() => provider.stopAllPolling());

describe('SideShiftProvider.getQuote (BTC <-> L-USDt)', () => {
  it.each<[string, number, string | undefined, string]>([
    ['a missing pair rate', 0, undefined, SHIFT.rate],
    ['a zero quote rate', QUOTE.sendAmount, SHIFT.rate, '0'],
  ])('refuses %s instead of pricing with it', async (_, sendAmount, pairRate, quoteRate) => {
    mockGetPairInfo.mockResolvedValue({ rate: pairRate, min: '0.00001197', max: '0.71837358' });
    mockRequestQuote.mockResolvedValue({
      id: 'quote-1',
      expiresAt: SHIFT.expiresAt,
      rate: quoteRate,
      depositAmount: SHIFT.depositAmount,
      settleAmount: SHIFT.settleAmount,
    });

    await expect(
      provider.getQuote({ sendAsset: btcAsset, receiveAsset: usdtAsset, sendAmount }),
    ).rejects.toMatchObject({ code: SwapProviderErrorCode.CROSS_CHAIN_QUOTE_FAILED });
  });
});

describe('SideShiftProvider.createOrder (BTC <-> L-USDt)', () => {
  it('opens the shift and dry-runs the deposit the wallet will pay', async () => {
    await expect(provider.createOrder(QUOTE)).resolves.toMatchObject({
      serviceOrderId: 'shift-1',
      depositAddress: DEPOSIT_ADDRESS,
      settleAddress: LIQUID_ADDRESS,
      refundAddress: BTC_ADDRESS,
      quote: { depositTxFee: { amount: 150, feeRate: PEG_FEE_CONFIG.FALLBACK_BTC_FEE_RATE } },
    });
  });

  it.each<[string, Partial<SideShiftFixedOrderResponse>]>([
    ['another quote', { quoteId: 'quote-2' }],
    ['another deposit amount', { depositAmount: '0.00100001' }],
    ['another settle amount', { settleAmount: '82.7' }],
    ['another settle address', { settleAddress: 'lq1-someone-else' }],
    ['another refund address', { refundAddress: 'bc1q-someone-else' }],
    ['no refund address', { refundAddress: undefined }],
    ['another settle network', { settleNetwork: 'ethereum' }],
  ])('refuses a shift with %s before dry-running a deposit', async (_, echo) => {
    mockCreateFixedOrder.mockResolvedValue({ ...SHIFT, ...echo });

    await expect(provider.createOrder(QUOTE)).rejects.toMatchObject({
      code: SwapProviderErrorCode.SWAP_ORDER_MISMATCH,
    });
    expect(mockEstimateFee).not.toHaveBeenCalled();
  });
});

describe('SideShiftProvider.executeSwap (BTC <-> L-USDt)', () => {
  withRealDatabase();

  const order = (expiresInMs: number): SwapOrder => ({
    id: 'o',
    quote: { ...QUOTE, depositTxFee: { amount: 150, feeRate: 4 } },
    status: SwapFlowState.PENDING_EXECUTION,
    serviceOrderId: 'shift-1',
    depositAddress: DEPOSIT_ADDRESS,
    settleAddress: LIQUID_ADDRESS,
    refundAddress: BTC_ADDRESS,
    expiresAt: Date.now() + expiresInMs,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  });

  it('saves the row before signing, then links the broadcast deposit', async () => {
    let rowAtSigning: unknown;
    bitcoin.signTransaction.mockImplementation(async (tx: object) => {
      rowAtSigning = await swapOrderStorage.getByOrderId('shift-1');
      return tx;
    });

    await expect(provider.executeSwap(order(15 * 60_000))).resolves.toMatchObject({
      status: SwapFlowState.EXECUTING,
      txHash: 'deposit-txid',
    });

    expect(rowAtSigning).toMatchObject({ status: SwapOrderStatus.WAITING });
    expect(await swapOrderStorage.getByOrderId('shift-1')).toMatchObject({
      onchainTxHash: 'deposit-txid',
      expiresAt: undefined,
    });
  });

  it('pays nothing into a shift about to expire', async () => {
    const result = await provider.executeSwap(order(SIDESHIFT_CONFIG.walletDepositBufferMs - 1));

    expect(result.status).toBe(SwapFlowState.FAILED);
    expect(bitcoin.createTransaction).not.toHaveBeenCalled();
    expect(await swapOrderStorage.getByOrderId('shift-1')).toBeNull();
  });
});
