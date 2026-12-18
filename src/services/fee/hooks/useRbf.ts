import { useCallback } from 'react';
import { walletService } from '../../wallet/WalletService';
import { AssetId } from '../../wallet/types';
import { VB_PER_KB } from '../constants';

export interface RbfTransactionInfo {
  /** Original fee rate in Sat/vB */
  feeRate: number;
  /** Transaction virtual size in vbytes */
  vsize: number;
  /** Original fee in satoshis */
  fee: number;
  /** Minimum new fee rate in Sat/vB (ceil(original) + 1) */
  minFeeRate: number;
  /** Original transaction amount in satoshis (signed negative for outgoing) */
  amount: number;
  /** Destination address from the original transaction */
  receiveAddress: string | undefined;
}

export interface UseRbfResult {
  /** Get original transaction info needed for the RBF fee input screen */
  getOriginalTransaction: (txHash: string) => RbfTransactionInfo | null;
  /** Create, sign, and broadcast the replacement transaction */
  sendRbfTransaction: (params: {
    txHash: string;
    feeRate: number;
  }) => Promise<{ newTxHash: string }>;
}

/**
 * @example
 * ```tsx
 * const { getOriginalTransaction, sendRbfTransaction } = useRbf();
 * const info = getOriginalTransaction(txHash);
 * // info.minFeeRate, info.vsize, info.fee
 * const { newTxHash } = await sendRbfTransaction({ txHash, feeRate: newRate });
 * ```
 */
export function useRbf(): UseRbfResult {
  const getOriginalTransaction = useCallback((txHash: string): RbfTransactionInfo | null => {
    const tx = walletService.getBitcoinTransactionByHash(txHash);
    if (!tx) return null;

    const feeRateKb = tx.fee_rate;
    const vsize = tx.transaction_vsize;
    const fee = tx.fee;

    if (feeRateKb == null || vsize == null || fee == null) return null;

    // GDK fee_rate is in sat/kB — convert to Sat/vB
    const feeRateVb = feeRateKb / VB_PER_KB;
    // Minimum new rate: round up original + 1 Sat/vB
    const minFeeRate = Math.ceil(feeRateVb) + 1;

    // Amount and address for constructing the Transaction object on success
    const amount = tx.satoshi?.[AssetId.BTC] || 0;
    const receiveAddress = tx.outputs?.[0]?.address;

    return {
      feeRate: feeRateVb,
      vsize,
      fee,
      minFeeRate,
      amount,
      receiveAddress,
    };
  }, []);

  const sendRbfTransaction = useCallback((params: { txHash: string; feeRate: number }) => {
    return walletService.sendRbfTransaction(params);
  }, []);

  return {
    getOriginalTransaction,
    sendRbfTransaction,
  };
}
