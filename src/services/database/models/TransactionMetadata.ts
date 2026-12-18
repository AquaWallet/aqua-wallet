/**
 * Persisted in `transaction_metadata` — augments raw GDK transactions with
 * what GDK doesn't store.
 */

export class TransactionMetadata {
  txHash!: string;
  walletId!: string;
  assetId!: string;
  network!: string;
  txType!: string;
  receiveAddress?: string;
  swapOrderId?: string;
  note?: string;
  fiatRateAtExecution?: string;
  currencyAtExecution?: string;
  assetFee?: string;
  blindingData?: string;
  createdAt!: Date;
  updatedAt!: Date;

  constructor(init?: Partial<TransactionMetadata>) {
    if (init) Object.assign(this, init);
  }
}
