import { t } from '../../i18n';

/** Filter value meaning "no category filter". Not a provider category. */
export const ALL_CATEGORIES = 'all';

/** Filter value for the user's saved cards. Shares the chip row with categories but is not one. */
export const FAVORITE_CARDS = 'favorites';

const CATEGORY_LABEL_KEYS = {
  Automotive: 'giftCardCategoryAutomotive',
  Bitcoin: 'giftCardCategoryBitcoin',
  Charity: 'giftCardCategoryCharity',
  Children: 'giftCardCategoryChildren',
  Clothing: 'giftCardCategoryClothing',
  'Electronics and Gaming': 'giftCardCategoryElectronicsGaming',
  Entertainment: 'giftCardCategoryEntertainment',
  'Food and Drink': 'giftCardCategoryFoodAndDrink',
  Gifts: 'giftCardCategoryGifts',
  'Health & Beauty': 'giftCardCategoryHealthBeauty',
  'Home & Office': 'giftCardCategoryHomeOffice',
  Others: 'giftCardCategoryOthers',
  Pets: 'giftCardCategoryPets',
  Popular: 'giftCardCategoryPopular',
  'Prepaid Card': 'giftCardCategoryPrepaidCard',
  'Sports & Outdoors': 'giftCardCategorySportsOutdoors',
  Travel: 'giftCardCategoryTravel',
} as const;

export function giftCardCategoryLabel(category: string): string {
  const key = CATEGORY_LABEL_KEYS[category as keyof typeof CATEGORY_LABEL_KEYS];
  return key ? t(key) : category;
}
