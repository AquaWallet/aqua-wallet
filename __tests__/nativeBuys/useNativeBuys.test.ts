import { renderHook, waitFor } from '@testing-library/react-native';
import { useNativeBuys } from '../../src/services/nativeBuys/hooks/useNativeBuys';

const mockGetQuotes = jest.fn();
const mockIsVerificationRequired = jest.fn();
let mockIsAuthenticated = false;
let mockSyntheticQuote: object | null = null;

jest.mock('../../src/services/nativeBuys/NativeBuysService', () => ({
  nativeBuysService: { getQuotes: (...args: unknown[]) => mockGetQuotes(...args) },
}));

jest.mock('../../src/services/nativeBuys/types', () => ({
  ...jest.requireActual('../../src/services/nativeBuys/types'),
  parseRampProvider: (raw: string) => raw,
}));

jest.mock('../../src/services/nativeBuys/providers', () => ({
  getAllProviderHandlers: () => [
    {
      provider: 'test-provider',
      requiresJan3Auth: true,
      isAvailable: () => true,
      buildQuote: () => mockSyntheticQuote,
      isVerificationRequired: (...args: unknown[]) => mockIsVerificationRequired(...args),
    },
  ],
}));

jest.mock('../../src/services/account/useAccount', () => ({
  useAccount: () => ({ isAuthenticated: mockIsAuthenticated }),
}));

jest.mock('../../src/services/useApp', () => ({
  useApp: () => ({ currentWallet: { id: 'wallet-1' } }),
}));

jest.mock('../../src/services/settings/hooks/useWalletSettings', () => ({
  useWalletSettings: () => ({ region: 'US', referenceCurrency: 'USD' }),
}));

jest.mock('../../src/services/utils/useUtils', () => ({
  useUtils: () => ({ units: { convertToSmallestUnit: (value: number) => value } }),
}));

jest.mock('../../src/services/price/hooks/useExchangeRate', () => ({
  useExchangeRate: () => ({ rate: null, fiatToSatoshi: () => 0 }),
}));

jest.mock('../../src/hooks/useCountdown', () => ({
  useCountdown: () => ({ start: jest.fn(), stop: jest.fn(), secondsRemaining: null }),
}));

const backendQuote = {
  id: 'quote-1',
  provider: 'test-provider',
  rate: '65000',
  payout: '0.0015',
  methods: [],
  expiration: '',
  logo: '',
};

describe('useNativeBuys JAN3-gated providers', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSyntheticQuote = null;
    mockGetQuotes.mockResolvedValue({ quotes: [backendQuote] });
    mockIsVerificationRequired.mockResolvedValue(true);
  });

  it('hides the price and skips the verification check while logged out', async () => {
    mockIsAuthenticated = false;
    const { result } = await renderHook(() => useNativeBuys(100));

    await waitFor(() => expect(result.current.quotes).toHaveLength(1));

    expect(result.current.loginRequiredByProvider).toEqual({ 'test-provider': true });
    expect(result.current.quotes[0]).toMatchObject({ id: 'quote-1', payout: '', rate: '' });
    expect(mockIsVerificationRequired).not.toHaveBeenCalled();
  });

  it('shows the price and runs the verification check once logged in', async () => {
    mockIsAuthenticated = true;
    const { result } = await renderHook(() => useNativeBuys(100));

    await waitFor(() => expect(result.current.quotes).toHaveLength(1));

    expect(result.current.loginRequiredByProvider).toEqual({ 'test-provider': false });
    expect(result.current.quotes[0]).toMatchObject({ payout: '0.0015', rate: '65000' });
    await waitFor(() =>
      expect(result.current.verificationRequiredByProvider).toEqual({ 'test-provider': true }),
    );
  });
});

describe('useNativeBuys backend quotes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsAuthenticated = true;
    mockGetQuotes.mockResolvedValue({ quotes: [backendQuote] });
    mockIsVerificationRequired.mockResolvedValue(false);
  });

  it('skips the backend when every available provider builds its own quote', async () => {
    mockSyntheticQuote = { ...backendQuote, id: null, rate: '', payout: '' };
    const { result } = await renderHook(() => useNativeBuys(100));

    await waitFor(() => expect(result.current.quotes).toHaveLength(1));

    expect(mockGetQuotes).not.toHaveBeenCalled();
    expect(result.current.quoteError).toBe(false);
    expect(result.current.quotes[0].id).toBeNull();
  });

  it('asks the backend when a provider relies on backend quotes', async () => {
    mockSyntheticQuote = null;
    const { result } = await renderHook(() => useNativeBuys(100));

    await waitFor(() => expect(result.current.quotes).toHaveLength(1));

    expect(mockGetQuotes).toHaveBeenCalledWith('USD', 100, 'US');
    expect(result.current.quotes[0].id).toBe('quote-1');
  });
});
