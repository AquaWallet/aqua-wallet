import { act, renderHook } from '@testing-library/react-native';
import { useFeeQuote } from '../../src/services/fee/hooks/useFeeQuote';
import { resolveSendFeeQuote } from '../../src/services/fee/sendFee';
import type { SendFeeQuote } from '../../src/services/fee/sendFee';
import { TransactionPriority } from '../../src/services/fee/types';
import { Asset, AssetId } from '../../src/services/wallet/types';

const quote = resolveSendFeeQuote({
  asset: Asset.fromId(AssetId.BTC),
  sendAll: false,
  amount: 10_000,
  gdkEstimate: { fee: 110, vsize: 110, sendAmount: 10_000 },
  gdkError: null,
  rates: {
    [TransactionPriority.ECONOMY]: 2,
    [TransactionPriority.STANDARD]: 2,
    [TransactionPriority.PRIORITY]: 5,
    minimum: 1,
  },
  taxiFee: null,
  networkFeeAssetBalance: 50_000,
  assetBalance: 50_000,
});

it('keeps canSend off until the fetch settles, even with a payable quote already in place', async () => {
  let settle: (next: SendFeeQuote) => void = () => undefined;
  const fetchQuote = () =>
    new Promise<SendFeeQuote>(resolve => {
      settle = resolve;
    });
  const { result } = await renderHook(() => useFeeQuote({ fetchQuote, enabled: true }));

  await act(() => result.current.commitQuote(quote));

  expect(result.current.fee.selectedFee?.isEnabled).toBe(true);
  expect(result.current.fee.canSend).toBe(false);

  await act(async () => settle(quote));

  expect(result.current.fee.canSend).toBe(true);
});
