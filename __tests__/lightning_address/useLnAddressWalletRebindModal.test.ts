import { act, renderHook } from '@testing-library/react-native';
import { useLnAddressWalletRebindModal } from '../../src/services/lightning-address/hooks/useLnAddressWalletRebindModal';
import type { Jan3AuthState } from '../../src/services/account/types';

const mockActivateLnAddress = jest.fn<Promise<void>, []>();
const mockSignOut = jest.fn<Promise<void>, []>();
let mockAuthState: Jan3AuthState = { status: 'pendingWalletRebind' };

jest.mock('../../src/services/account/useAccount', () => ({
  useAccount: () => ({
    authState: mockAuthState,
    isLoading: false,
    error: null,
    activateLnAddress: mockActivateLnAddress,
    signOut: mockSignOut,
  }),
}));

const deferred = () => {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

describe('useLnAddressWalletRebindModal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAuthState = { status: 'pendingWalletRebind' };
    mockSignOut.mockResolvedValue();
  });

  it('shows the modal when a rebind is pending', async () => {
    const { result } = await renderHook(() => useLnAddressWalletRebindModal());
    expect(result.current.visible).toBe(true);
    expect(result.current.isActivating).toBe(false);
    expect(result.current.isDismissible).toBe(true);
  });

  it('is activating while the move is in flight', async () => {
    const pending = deferred();
    mockActivateLnAddress.mockReturnValue(pending.promise);
    const { result } = await renderHook(() => useLnAddressWalletRebindModal());

    await act(() => result.current.onPrimaryPress());

    expect(result.current.isActivating).toBe(true);

    await act(async () => pending.resolve());

    expect(result.current.isActivating).toBe(false);
  });

  it('ignores repeat primary taps while activating', async () => {
    mockActivateLnAddress.mockReturnValue(deferred().promise);
    const { result } = await renderHook(() => useLnAddressWalletRebindModal());

    await act(() => result.current.onPrimaryPress());
    await act(() => result.current.onPrimaryPress());

    expect(mockActivateLnAddress).toHaveBeenCalledTimes(1);
  });

  it('reports a failed move and allows a retry', async () => {
    const failure = new Error('boom');
    mockActivateLnAddress.mockRejectedValue(failure);
    const onActivateError = jest.fn();
    const { result } = await renderHook(() => useLnAddressWalletRebindModal({ onActivateError }));

    await act(async () => result.current.onPrimaryPress());

    expect(onActivateError).toHaveBeenCalledWith(failure);
    expect(result.current.isActivating).toBe(false);
    expect(result.current.visible).toBe(true);

    await act(async () => result.current.onPrimaryPress());
    expect(mockActivateLnAddress).toHaveBeenCalledTimes(2);
  });

  it('signs out when dismissed after a failed move', async () => {
    mockActivateLnAddress.mockRejectedValue(new Error('boom'));
    const { result } = await renderHook(() => useLnAddressWalletRebindModal());

    await act(async () => result.current.onPrimaryPress());
    await act(() => result.current.onClose());

    expect(mockSignOut).toHaveBeenCalledTimes(1);
  });

  it('does not sign out when the sheet closes after a successful move', async () => {
    mockActivateLnAddress.mockResolvedValue();
    const { result, rerender } = await renderHook(() => useLnAddressWalletRebindModal());

    await act(async () => result.current.onPrimaryPress());
    mockAuthState = {
      status: 'authenticated',
      profile: {} as Extract<Jan3AuthState, { status: 'authenticated' }>['profile'],
    };
    await rerender({});
    await act(() => result.current.onClose());

    expect(result.current.visible).toBe(false);
    expect(mockSignOut).not.toHaveBeenCalled();
  });
});
