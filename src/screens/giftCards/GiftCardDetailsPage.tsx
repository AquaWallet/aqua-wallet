import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import {
  AquaButton,
  AquaDivider,
  AquaIcon,
  AquaSkeleton,
  EmptyListState,
  GiftCard,
  GiftCardDescription,
} from '../../components';
import { useTranslation, type GiftCardProduct } from '../../services';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme';

const PREVIEW_SKELETON_HEIGHT = 210;

export interface GiftCardDetailsPageProps {
  product: GiftCardProduct | null;
  isLoading: boolean;
  error: Error | null;
  retry: () => void;
  priceRange: string;
  region?: string;
  onBuy: () => void;
  onSendAsGift?: () => void;
}

export const GiftCardDetailsPage: React.FC<GiftCardDetailsPageProps> = ({
  product,
  isLoading,
  error,
  retry,
  priceRange,
  region,
  onBuy,
  onSendAsGift,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();

  const renderContent = () => {
    if (isLoading) {
      return (
        <AquaSkeleton.Group gap={spacing.m1}>
          <AquaSkeleton.Box width="100%" height={PREVIEW_SKELETON_HEIGHT} borderRadius={16} />
          <AquaSkeleton.Text lines={4} lastLineWidth="60%" />
        </AquaSkeleton.Group>
      );
    }

    if (error || !product) {
      return (
        <EmptyListState
          icon={<AquaIcon.gift size={32} color={theme.colors.textSecondary} />}
          title={t('giftCardNotFoundTitle')}
          subtitle={t('giftCardNotFoundMessage')}
        />
      );
    }

    return (
      <>
        <GiftCard variant="long" product={product} priceRange={priceRange} country={region} />
        <AquaDivider />
        <View style={styles.description}>
          <GiftCardDescription blocks={product.description} />
        </View>
      </>
    );
  };

  return (
    <View style={styles.container}>
      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
        {renderContent()}
      </ScrollView>
      {error && !isLoading ? (
        <View style={styles.footer}>
          <AquaButton.secondary text={t('tryAgain')} onPress={retry} />
        </View>
      ) : null}
      {product ? (
        <View
          style={[
            styles.footer,
            {
              backgroundColor: theme.colors.surfaceBackground,
              borderTopColor: theme.colors.surfaceBorderPrimary,
              borderTopWidth: 1,
            },
          ]}
        >
          <AquaButton.primary text={t('giftCardBuyButton')} onPress={onBuy} />
          {onSendAsGift ? (
            <AquaButton.secondary text={t('giftCardSendAsGiftButton')} onPress={onSendAsGift} />
          ) : null}
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: spacing.m1,
    gap: spacing.m1,
  },
  description: {
    paddingHorizontal: spacing.m1,
  },
  footer: {
    paddingHorizontal: spacing.m1,
    paddingTop: 12,
    paddingBottom: 12,
    gap: spacing.m1,
  },
});
