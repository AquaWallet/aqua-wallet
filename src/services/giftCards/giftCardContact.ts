import { isValidEmail } from '../../utils/isValidEmail';
import type { GiftCardContact, GiftCardPurchaseIntent } from './types';

export const EMPTY_GIFT_CARD_CONTACT: GiftCardContact = {
  email: '',
  recipientName: '',
  senderName: '',
  message: '',
};

type GiftCardContactErrorKey = 'fieldRequired' | 'invalidEmail';

type GiftCardContactErrors = Partial<
  Record<'email' | 'recipientName' | 'senderName', GiftCardContactErrorKey>
>;

/** A self-purchase needs only a delivery email; a gift also needs both names. The message is optional. */
export function validateGiftCardContact(
  intent: GiftCardPurchaseIntent,
  contact: GiftCardContact,
): GiftCardContactErrors {
  const errors: GiftCardContactErrors = {};
  const email = contact.email.trim();
  if (!email) {
    errors.email = 'fieldRequired';
  } else if (!isValidEmail(email)) {
    errors.email = 'invalidEmail';
  }
  if (intent === 'gift') {
    if (!contact.recipientName.trim()) errors.recipientName = 'fieldRequired';
    if (!contact.senderName.trim()) errors.senderName = 'fieldRequired';
  }
  return errors;
}

export function isGiftCardContactComplete(
  intent: GiftCardPurchaseIntent,
  contact: GiftCardContact,
): boolean {
  return Object.keys(validateGiftCardContact(intent, contact)).length === 0;
}
