/** Persisted in `saved_gift_cards`: a card the user favorited, by the provider's own id. */

export class SavedGiftCard {
  walletId!: string;
  provider!: string;
  cardId!: string;
  createdAt!: Date;
  updatedAt!: Date;

  constructor(init?: Partial<SavedGiftCard>) {
    if (init) Object.assign(this, init);
  }
}
