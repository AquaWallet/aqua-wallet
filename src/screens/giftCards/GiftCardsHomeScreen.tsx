import React, { useState } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AquaTopAppBar,
  AquaSegmentedControl,
  AquaSearchField,
  AquaCountryFlag,
  AquaModalSheet,
  AquaIcon,
  GiftCardCategoryChips,
  GiftCardsBuyTab,
  GiftCardsYourTab,
} from '../../components';
import { useAppNavigation } from '../../navigation';
import { useTranslation, useGiftCards } from '../../services';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme';

export const GiftCardsHomeScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const giftCards = useGiftCards();
  // Keyed by the error itself: dismissing the catalog's failure must not hide a later one from the order list.
  const [dismissedError, setDismissedError] = useState<Error | null>(null);

  const handleRetry = () => {
    setDismissedError(null);
    giftCards.retry();
  };

  // Handed to whichever tab is active — each one owns its own scroll, so the
  // header has to ride inside it to keep scrolling away with the content.
  const header = (
    <View style={styles.header}>
      <AquaSegmentedControl
        options={giftCards.tabOptions}
        selected={giftCards.tab}
        onChange={giftCards.setTab}
      />
      <AquaSearchField initialValue={giftCards.search} onChanged={giftCards.onSearchChange} />
      {giftCards.tab === 'buy' ? (
        <GiftCardCategoryChips
          options={giftCards.buyCategoryOptions}
          selected={giftCards.buyCategory}
          onChange={giftCards.setBuyCategory}
        />
      ) : null}
    </View>
  );

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar
        title={giftCards.tab === 'buy' ? t('giftCardsBuyTitle') : t('giftCardsHomeTitle')}
        onBackPressed={() => navigation.goBack()}
        actions={
          giftCards.region
            ? [
                <TouchableOpacity
                  key="region"
                  onPress={giftCards.onRegionPress}
                  accessibilityRole="button"
                  accessibilityLabel={t('giftCardsChangeRegion')}
                >
                  <AquaCountryFlag iso={giftCards.region} size={24} />
                </TouchableOpacity>,
              ]
            : undefined
        }
      />
      {giftCards.tab === 'buy' ? (
        <GiftCardsBuyTab
          state={giftCards.buyState}
          onProductPress={giftCards.onProductPress}
          header={header}
        />
      ) : (
        <GiftCardsYourTab
          orders={giftCards.orders}
          isLoading={giftCards.isLoadingOrders}
          onOrderPress={giftCards.onOrderPress}
          header={header}
        />
      )}
      <AquaModalSheet
        visible={giftCards.error !== null && giftCards.error !== dismissedError}
        onClose={() => setDismissedError(giftCards.error)}
        title={t('somethingWentWrong')}
        message={t('giftCardsLoadError')}
        primaryButtonText={t('tryAgain')}
        onPrimaryButtonPress={handleRetry}
        icon={<AquaIcon.warning color={theme.colors.textInverse} size={24} />}
        iconVariant="warning"
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    gap: spacing.m2,
    marginBottom: spacing.m2,
  },
});
