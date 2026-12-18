import React from 'react';
import { View, StyleSheet, TouchableOpacity, StyleProp, ViewStyle } from 'react-native';
import { AquaText } from '../Text/AquaText';
import { AquaCountryFlag } from '../CountryFlag/AquaCountryFlag';
import { useTranslation } from '../../services';
import type { GiftCardImageCrop, GiftCardImageShape, GiftCardSummary } from '../../services';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme';
import { GIFT_CARD_LOGO_ASPECT_RATIO, GiftCardBrandLogo } from './GiftCardBrandLogo';

const LONG_MONOGRAM_SIZE = 48;
const SHORT_MONOGRAM_SIZE = 40;
export { GIFT_CARD_LOGO_ASPECT_RATIO };
const LONG_CARD_BORDER_RADIUS = 16;
const WORKS_IN_PILL_RADIUS = 32;
const WORKS_IN_PILL_GAP = 6;

function primaryImage(product: GiftCardSummary): {
  imageUrl?: string;
  imageShape?: GiftCardImageShape;
  imageCrop?: GiftCardImageCrop;
} {
  if (product.wideImageUrl) {
    return { imageUrl: product.wideImageUrl, imageShape: 'wide', imageCrop: product.imageCrop };
  }
  return product.squareImageUrl ? { imageUrl: product.squareImageUrl, imageShape: 'square' } : {};
}

interface GiftCardShortProps {
  variant: 'short';
  product: GiftCardSummary;
  /** Pre-formatted so the container formats once for the whole list. */
  priceRange: string;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}

interface GiftCardLongProps {
  variant: 'long';
  product: GiftCardSummary;
  priceRange: string;
  /** Region the catalog was fetched for; preferred for "works in" when the card covers it. */
  country?: string;
}

type GiftCardProps = GiftCardShortProps | GiftCardLongProps;

const GiftCardShort: React.FC<Omit<GiftCardShortProps, 'variant'>> = ({
  product,
  priceRange,
  onPress,
  style,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const { imageUrl, imageShape, imageCrop } = primaryImage(product);

  return (
    <TouchableOpacity activeOpacity={0.7} onPress={onPress} style={style}>
      <GiftCardBrandLogo
        name={product.name}
        imageUrl={imageUrl}
        imageShape={imageShape}
        imageCrop={imageCrop}
        monogramSize={SHORT_MONOGRAM_SIZE}
        style={styles.shortLogo}
      />
      <View style={styles.shortText}>
        <View style={styles.shortTitleRow}>
          <AquaText.body1SemiBold
            text={product.name}
            color={theme.colors.textPrimary}
            style={styles.titleText}
          />
          {product.discountPercentage != null && (
            <AquaText.caption1SemiBold
              text={t('giftCardRewardPercent', { percent: product.discountPercentage })}
              color={theme.colors.accentBrand}
            />
          )}
        </View>
        <AquaText.body2Medium text={priceRange} color={theme.colors.textSecondary} />
      </View>
    </TouchableOpacity>
  );
};

export interface GiftCardHeroProps {
  name: string;
  imageUrl?: string;
  imageShape?: GiftCardImageShape;
  imageCrop?: GiftCardImageCrop;
  amount: string;
  reward?: string;
  worksIn?: string;
}

export const GiftCardHero: React.FC<GiftCardHeroProps> = ({
  name,
  imageUrl,
  imageShape,
  imageCrop,
  amount,
  reward,
  worksIn,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();

  return (
    <View>
      <View style={styles.longLogoWrapper}>
        <GiftCardBrandLogo
          name={name}
          imageUrl={imageUrl}
          imageShape={imageShape}
          imageCrop={imageCrop}
          monogramSize={LONG_MONOGRAM_SIZE}
          style={styles.longLogo}
        />
        {worksIn ? (
          <View style={[styles.worksInPill, { backgroundColor: theme.colors.surfacePrimary }]}>
            <AquaText.caption1SemiBold
              text={t('giftCardWorksIn')}
              color={theme.colors.textPrimary}
            />
            <AquaCountryFlag iso={worksIn} size={16} />
          </View>
        ) : null}
      </View>
      <View style={styles.longTitleRow}>
        <AquaText.h4SemiBold
          text={name}
          color={theme.colors.textPrimary}
          style={styles.titleText}
        />
        <AquaText.body1SemiBold text={amount} color={theme.colors.textPrimary} />
      </View>
      {reward ? (
        <AquaText.body2Medium
          text={reward}
          color={theme.colors.accentBrand}
          style={styles.rewardLabel}
        />
      ) : null}
    </View>
  );
};

const GiftCardLong: React.FC<Omit<GiftCardLongProps, 'variant'>> = ({
  product,
  priceRange,
  country,
}) => {
  const { t } = useTranslation();

  // Being in a region's catalog does not mean the card is redeemable there —
  // Argentina returns US-only cards. Show our region when the card covers it,
  // otherwise a country it actually lists.
  const worksIn = country && product.countries.includes(country) ? country : product.countries[0];
  const { imageUrl, imageShape, imageCrop } = primaryImage(product);

  return (
    <GiftCardHero
      name={product.name}
      imageUrl={imageUrl}
      imageShape={imageShape}
      imageCrop={imageCrop}
      amount={priceRange}
      reward={
        product.discountPercentage != null
          ? t('giftCardRewardLabel', { percent: product.discountPercentage })
          : undefined
      }
      worksIn={worksIn}
    />
  );
};

export const GiftCard: React.FC<GiftCardProps> = props => {
  if (props.variant === 'long') {
    return (
      <GiftCardLong product={props.product} priceRange={props.priceRange} country={props.country} />
    );
  }
  return (
    <GiftCardShort
      product={props.product}
      priceRange={props.priceRange}
      onPress={props.onPress}
      style={props.style}
    />
  );
};

const styles = StyleSheet.create({
  longLogoWrapper: {
    marginBottom: spacing.m1,
  },
  longLogo: {
    width: '100%',
    aspectRatio: GIFT_CARD_LOGO_ASPECT_RATIO,
    borderRadius: LONG_CARD_BORDER_RADIUS,
  },
  worksInPill: {
    position: 'absolute',
    top: spacing.m1,
    right: spacing.m1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: WORKS_IN_PILL_GAP,
    paddingHorizontal: spacing.m1,
    paddingVertical: spacing.xs,
    borderRadius: WORKS_IN_PILL_RADIUS,
  },
  longTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.m1,
  },
  shortLogo: {
    width: '100%',
    aspectRatio: GIFT_CARD_LOGO_ASPECT_RATIO,
    borderRadius: spacing.s,
    marginBottom: spacing.s,
  },
  shortText: {
    gap: spacing.xs,
  },
  shortTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  titleText: {
    flexShrink: 1,
  },
  rewardLabel: {
    marginTop: spacing.s,
  },
});
