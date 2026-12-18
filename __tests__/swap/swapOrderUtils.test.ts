import {
  ghostTxId,
  isSwapOrderFailed,
  getOrderProviderName,
  formatOrderErrorMessage,
} from '../../src/services/swap/swapOrderUtils';
import {
  SwapOrderStatus,
  SwapOrderErrorMessage,
  SwapType,
  ServiceType,
} from '../../src/services/swap/types';
import i18n from '../../src/i18n';
import { SwapOrder, type PegStatusTransaction } from '../../src/services/database/models/SwapOrder';

const nonPegOrder = (status: SwapOrderStatus): SwapOrder =>
  new SwapOrder({ swapType: SwapType.CROSS_CHAIN_SWAP, status });

const pegTx = (txState: PegStatusTransaction['txState']): PegStatusTransaction => ({
  txHash: 'hash',
  vout: 0,
  amount: 100,
  status: 'unused',
  txState,
  txStateCode: 0,
  detectedConfs: 0,
  totalConfs: 0,
  createdAt: 0,
});

const pegOrder = (status: SwapOrderStatus, transactions: PegStatusTransaction[] = []): SwapOrder =>
  new SwapOrder({
    swapType: SwapType.PEG_IN,
    status,
    pegStatusJson: transactions.length
      ? {
          orderId: 'order',
          pegIn: true,
          depositAddress: 'addr',
          receiveAddress: 'addr',
          createdAt: 0,
          expiresAt: 0,
          transactions,
        }
      : undefined,
  });

describe('isSwapOrderFailed', () => {
  describe('non-peg swap order', () => {
    it.each([
      SwapOrderStatus.FAILED,
      SwapOrderStatus.REFUNDING,
      SwapOrderStatus.REFUNDED,
      SwapOrderStatus.EXPIRED,
      SwapOrderStatus.INVALID,
      SwapOrderStatus.ABANDONED,
    ])('returns true for status %s', status => {
      expect(isSwapOrderFailed(nonPegOrder(status))).toBe(true);
    });

    it.each([
      SwapOrderStatus.WAITING,
      SwapOrderStatus.PROCESSING,
      SwapOrderStatus.EXCHANGING,
      SwapOrderStatus.SENDING,
      SwapOrderStatus.COMPLETED,
    ])('returns false for status %s', status => {
      expect(isSwapOrderFailed(nonPegOrder(status))).toBe(false);
    });
  });

  describe('peg swap order', () => {
    it('returns true when the only peg transaction is InsufficientAmount', () => {
      const order = pegOrder(SwapOrderStatus.WAITING, [pegTx('InsufficientAmount')]);
      expect(isSwapOrderFailed(order)).toBe(true);
    });

    it.each<PegStatusTransaction['txState']>(['Done', 'Processing', 'Detected'])(
      'returns false when a %s transaction outranks InsufficientAmount',
      higherPriorityState => {
        const order = pegOrder(SwapOrderStatus.WAITING, [
          pegTx('InsufficientAmount'),
          pegTx(higherPriorityState),
        ]);
        expect(isSwapOrderFailed(order)).toBe(false);
      },
    );

    it('returns false when pegStatusJson is missing', () => {
      expect(isSwapOrderFailed(pegOrder(SwapOrderStatus.WAITING))).toBe(false);
    });

    it('still returns true for a peg order with a generic failed status', () => {
      expect(isSwapOrderFailed(pegOrder(SwapOrderStatus.FAILED))).toBe(true);
    });
  });
});

describe('ghostTxId', () => {
  // Literal ids, not a re-derivation of the helper — these are on-disk keys, so a rename
  // has to fail loudly.
  it('keys a peg order by its orderId', () => {
    expect(ghostTxId(new SwapOrder({ swapType: SwapType.PEG_OUT, orderId: 'o1' }))).toBe(
      'ghost_peg_o1',
    );
  });

  it('keys a non-peg order by its orderId', () => {
    expect(ghostTxId(new SwapOrder({ swapType: SwapType.ATOMIC_SWAP, orderId: 'o2' }))).toBe(
      'ghost_swap_o2',
    );
  });
});

describe('getOrderProviderName', () => {
  it('prefers the name stamped on the swap over one derived from the service type', () => {
    expect(getOrderProviderName({ serviceType: ServiceType.BOLTZ, lnProviderName: 'Indra' })).toBe(
      'Indra',
    );
  });

  it('falls back to the service type for a row written before the column existed', () => {
    // Such a row predates the migration, and Boltz is the only Lightning
    // provider it can have used - so the fallback is also the correct answer.
    expect(getOrderProviderName({ serviceType: ServiceType.BOLTZ })).toBe('Boltz');
  });

  it('leaves non-Lightning providers to the service type', () => {
    expect(getOrderProviderName({ serviceType: ServiceType.SIDESWAP })).toBe('SideSwap');
  });
});

describe('formatOrderErrorMessage', () => {
  // cimode renders keys, so a translated message is told apart from one passed through.
  beforeAll(() => i18n.changeLanguage('cimode'));
  afterAll(() => i18n.changeLanguage('en'));

  it('translates the messages we store', () => {
    expect(formatOrderErrorMessage(SwapOrderErrorMessage.ORDER_NOT_FOUND)).toBe(
      'swapOrderErrorNotFoundByProvider',
    );
    expect(formatOrderErrorMessage(SwapOrderErrorMessage.ORDER_ID_REJECTED)).toBe(
      'swapOrderErrorIdRejected',
    );
    expect(formatOrderErrorMessage(SwapOrderErrorMessage.SWAP_ID_NOT_FOUND)).toBe(
      'swapOrderErrorSwapIdNotFound',
    );
  });

  it("shows a provider's own text unchanged", () => {
    for (const text of ['Deposit expired after 24h', 'constructor', '__proto__', '']) {
      expect(formatOrderErrorMessage(text)).toBe(text);
    }
  });
});
