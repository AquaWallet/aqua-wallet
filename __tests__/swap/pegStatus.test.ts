import {
  consolidatePegStatus,
  pegOrderStatus,
  toDbPegStatus,
} from '../../src/services/swap/sideswap/pegStatus';
import type { PegTransaction } from '../../src/services/swap/sideswap/SideSwapTypes';
import { PegState, SwapOrderStatus } from '../../src/services/swap/types';

const tx = (over: Partial<PegTransaction> = {}): PegTransaction => ({
  tx_hash: 'a'.repeat(64),
  vout: 0,
  amount: 20000,
  status: 'Processing',
  tx_state: 'Processing',
  tx_state_code: 1,
  detected_confs: 1,
  total_confs: 2,
  created_at: 1790196722975,
  ...over,
});

describe('peg status', () => {
  it('turns SideSwap peg_status into the shape swap_orders stores', () => {
    const stored = toDbPegStatus({
      order_id: 'peg-1',
      peg_in: true,
      addr: 'bc1q-deposit',
      addr_recv: 'lq1-receive',
      created_at: 1790196722975,
      expires_at: 0,
      list: [tx({ tx_state: 'Done', payout: 19970, payout_txid: 'b'.repeat(64) })],
    });

    expect(stored).toEqual({
      orderId: 'peg-1',
      pegIn: true,
      depositAddress: 'bc1q-deposit',
      receiveAddress: 'lq1-receive',
      createdAt: 1790196722975,
      expiresAt: 0,
      transactions: [
        {
          txHash: 'a'.repeat(64),
          vout: 0,
          amount: 20000,
          status: 'Processing',
          txState: 'Done',
          txStateCode: 1,
          detectedConfs: 1,
          totalConfs: 2,
          createdAt: 1790196722975,
          payoutTxid: 'b'.repeat(64),
        },
      ],
    });
  });

  it('lets Done win over Processing, Processing over Detected, Detected over InsufficientAmount', () => {
    const insufficient = tx({ tx_state: 'InsufficientAmount' });
    const detected = tx({ tx_state: 'Detected' });
    const processing = tx({ tx_state: 'Processing' });
    const done = tx({ tx_state: 'Done' });

    expect(consolidatePegStatus({ list: [insufficient, detected, processing, done] }).state).toBe(
      PegState.DONE,
    );
    expect(consolidatePegStatus({ list: [insufficient, detected, processing] }).state).toBe(
      PegState.PROCESSING,
    );
    expect(consolidatePegStatus({ list: [insufficient, detected] })).toMatchObject({
      state: PegState.DETECTED,
      transaction: detected,
      detectedConfs: 1,
      totalConfs: 2,
    });
    expect(consolidatePegStatus({ list: [insufficient] }).state).toBe(PegState.INSUFFICIENT_AMOUNT);
    expect(consolidatePegStatus({ list: [] })).toEqual({ state: null, transaction: null });
  });

  it('maps each consolidated state to the order status the poller writes', () => {
    expect(pegOrderStatus(PegState.DETECTED)).toBe(SwapOrderStatus.PROCESSING);
    expect(pegOrderStatus(PegState.PROCESSING)).toBe(SwapOrderStatus.EXCHANGING);
    expect(pegOrderStatus(PegState.DONE)).toBe(SwapOrderStatus.SENDING);
    expect(pegOrderStatus(PegState.INSUFFICIENT_AMOUNT)).toBe(SwapOrderStatus.WAITING);
    expect(pegOrderStatus(null)).toBe(SwapOrderStatus.WAITING);
  });
});
