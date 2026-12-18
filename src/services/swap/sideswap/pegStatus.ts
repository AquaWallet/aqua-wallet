import type {
  PegStatusResult as DbPegStatusResult,
  PegStatusTransaction,
} from '../../database/models/SwapOrder';
import { PegState, SwapOrderStatus } from '../types';
import type { PegStatusResult, PegTransaction } from './SideSwapTypes';

/** One state for a peg order, out of SideSwap's per-transaction list. */
export interface ConsolidatedPegStatus {
  state: PegState | null;
  transaction: PegTransaction | null;
  detectedConfs?: number;
  totalConfs?: number;
}

function toDbPegTransaction(tx: PegTransaction): PegStatusTransaction {
  return {
    txHash: tx.tx_hash,
    vout: tx.vout,
    amount: tx.amount,
    status: tx.status,
    txState: tx.tx_state,
    txStateCode: tx.tx_state_code,
    detectedConfs: tx.detected_confs,
    totalConfs: tx.total_confs,
    createdAt: tx.created_at,
    payoutTxid: tx.payout_txid,
  };
}

/** SideSwap's `peg_status` in the camelCase shape `swap_orders.peg_status_json` stores. */
export function toDbPegStatus(ws: PegStatusResult): DbPegStatusResult {
  return {
    orderId: ws.order_id,
    pegIn: ws.peg_in,
    depositAddress: ws.addr,
    receiveAddress: ws.addr_recv,
    createdAt: ws.created_at,
    expiresAt: ws.expires_at,
    transactions: ws.list.map(toDbPegTransaction),
  };
}

/** Done wins over Processing, Processing over Detected, Detected over InsufficientAmount. */
export function consolidatePegStatus(
  pegStatus: Pick<PegStatusResult, 'list'>,
): ConsolidatedPegStatus {
  const transactions = pegStatus.list || [];

  if (transactions.length === 0) {
    return { state: null, transaction: null };
  }

  const doneTx = transactions.find(tx => tx.tx_state === PegState.DONE);
  if (doneTx) {
    return { state: PegState.DONE, transaction: doneTx };
  }

  const processingTx = transactions.find(tx => tx.tx_state === PegState.PROCESSING);
  if (processingTx) {
    return {
      state: PegState.PROCESSING,
      transaction: processingTx,
      detectedConfs: processingTx.detected_confs,
      totalConfs: processingTx.total_confs,
    };
  }

  const detectedTx = transactions.find(tx => tx.tx_state === PegState.DETECTED);
  if (detectedTx) {
    return {
      state: PegState.DETECTED,
      transaction: detectedTx,
      detectedConfs: detectedTx.detected_confs,
      totalConfs: detectedTx.total_confs,
    };
  }

  const insufficientTx = transactions.find(tx => tx.tx_state === PegState.INSUFFICIENT_AMOUNT);
  if (insufficientTx) {
    return { state: PegState.INSUFFICIENT_AMOUNT, transaction: insufficientTx };
  }

  return { state: null, transaction: null };
}

/**
 * The order status a consolidated state stands for. InsufficientAmount stays waiting: the
 * failure is read from the stored peg status JSON (`isSwapOrderFailed`). Done is only the payout
 * broadcast.
 */
export function pegOrderStatus(state: PegState | null): SwapOrderStatus {
  switch (state) {
    case PegState.DETECTED:
      return SwapOrderStatus.PROCESSING;
    case PegState.PROCESSING:
      return SwapOrderStatus.EXCHANGING;
    case PegState.DONE:
      return SwapOrderStatus.SENDING;
    default:
      return SwapOrderStatus.WAITING;
  }
}
