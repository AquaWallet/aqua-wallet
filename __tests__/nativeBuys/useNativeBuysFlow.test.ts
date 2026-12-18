import { act, renderHook } from '@testing-library/react-native';
import { useNativeBuysFlow } from '../../src/services/nativeBuys/hooks/useNativeBuysFlow';
import type { NativeBuysQuote } from '../../src/services/nativeBuys/types';
import { Routes } from '../../src/navigation/types';
import { CurrencyCode } from '../../src/services/utils/types';

const mockNavigate = jest.fn();
const mockProceed = jest.fn();
let mockIsAuthenticated = false;
let mockRequiresJan3Auth = true;

jest.mock('../../src/navigation', () => ({
  useAppNavigation: () => ({ navigate: mockNavigate }),
  Routes: jest.requireActual('../../src/navigation/types').Routes,
}));

jest.mock('../../src/services/account/useAccount', () => ({
  useAccount: () => ({ isAuthenticated: mockIsAuthenticated }),
}));

jest.mock('../../src/services/nativeBuys/types', () => ({
  ...jest.requireActual('../../src/services/nativeBuys/types'),
  parseRampProvider: (raw: string) => raw,
}));

jest.mock('../../src/services/nativeBuys/providers', () => ({
  getProviderHandler: () => ({
    requiresJan3Auth: mockRequiresJan3Auth,
    proceed: (...args: unknown[]) => mockProceed(...args),
  }),
}));

const quote: NativeBuysQuote = {
  id: null,
  provider: 'test-provider',
  rate: '',
  payout: '',
  methods: [],
  expiration: '',
  logo: '',
};

async function renderFlow() {
  return await renderHook(() =>
    useNativeBuysFlow({
      selectedQuote: quote,
      btcAddress: 'bc1qexample',
      fiatCurrency: CurrencyCode.USD,
      fiatAmount: 100,
      paymentMethod: null,
    }),
  );
}

describe('useNativeBuysFlow JAN3 gate', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockProceed.mockResolvedValue({ type: 'navigated' });
  });

  it('sends a logged-out user to login for a provider that needs JAN3', async () => {
    mockIsAuthenticated = false;
    mockRequiresJan3Auth = true;
    const { result } = await renderFlow();

    await act(() => result.current.handleContinue());

    expect(mockNavigate).toHaveBeenCalledWith(Routes.JAN3_LOGIN, { returnTo: Routes.NATIVE_BUYS });
    expect(mockProceed).not.toHaveBeenCalled();
  });

  it('proceeds for a logged-in user', async () => {
    mockIsAuthenticated = true;
    mockRequiresJan3Auth = true;
    const { result } = await renderFlow();

    await act(() => result.current.handleContinue());

    expect(mockProceed).toHaveBeenCalledTimes(1);
    expect(mockNavigate).not.toHaveBeenCalledWith(Routes.JAN3_LOGIN, expect.anything());
  });

  it('proceeds without a session for a provider that does not need JAN3', async () => {
    mockIsAuthenticated = false;
    mockRequiresJan3Auth = false;
    const { result } = await renderFlow();

    await act(() => result.current.handleContinue());

    expect(mockProceed).toHaveBeenCalledTimes(1);
  });
});
