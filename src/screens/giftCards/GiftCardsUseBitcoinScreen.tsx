import React from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AquaTopAppBar, AquaButton, AquaIcon } from '../../components';
import { Routes, useAppNavigation } from '../../navigation';
import { GiftCardProviderId, useTranslation, type GiftCardsTab } from '../../services';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme';

export const GiftCardsUseBitcoinScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();

  const openCatalog = (initialTab: GiftCardsTab) =>
    navigation.navigate(Routes.GIFT_CARDS, { provider: GiftCardProviderId.USEBITCOIN, initialTab });

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar onBackPressed={() => navigation.goBack()} />
      <View style={styles.logo}>
        <AquaIcon.useBitcoinLogo />
      </View>
      <View style={styles.buttons}>
        <AquaButton.primary
          text={t('giftCardsUseBitcoinShopButton')}
          onPress={() => openCatalog('buy')}
        />
        <AquaButton.secondary
          text={t('giftCardsUseBitcoinPastOrdersButton')}
          onPress={() => openCatalog('your')}
        />
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  logo: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttons: {
    paddingHorizontal: spacing.m1,
    paddingBottom: spacing.s,
    gap: spacing.m1,
  },
});
