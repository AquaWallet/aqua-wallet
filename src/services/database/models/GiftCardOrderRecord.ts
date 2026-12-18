export class GiftCardOrderRecord {
  walletId!: string;
  provider!: string;
  orderId!: string;
  cardId!: string;
  name!: string;
  imageUrl?: string;
  /** Face value, in `currency` major units. */
  amountFiat!: number;
  currency!: string;
  amount!: number;
  discount!: number;
  invoice!: string;
  expiresAt!: number;
  /** A `PaymentPhase`. */
  phase!: string;
  /** Milliseconds since the epoch; unset until the payment goes through. */
  paidAt?: number;
  /** The delivered codes as JSON; parsed by the storage service, not here. */
  codesJson?: string;
  preimage?: string;
  createdAt!: Date;
  updatedAt!: Date;

  constructor(init?: Partial<GiftCardOrderRecord>) {
    if (init) Object.assign(this, init);
  }
}
