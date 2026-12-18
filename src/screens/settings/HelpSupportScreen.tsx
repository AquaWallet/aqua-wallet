import React from 'react';
import { View, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAquaTheme } from '../../theme/theme';
import {
  AQUA_TOP_APP_BAR_CONTENT_TOP,
  AquaTopAppBar,
  MarketplaceTile,
  AquaIcon,
} from '../../components';
import { useAppNavigation } from '../../navigation';
import { version } from '../../../package.json';
import { getAquaZendeskUrl, AQUA_ZENDESK_FAQ_URL } from '../../config/urls';
import { useTranslation } from '../../services';
import { useLaunchUrl } from '../../hooks';

export const HelpSupportScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();

  const handleZendeskTap = useLaunchUrl(getAquaZendeskUrl(version));
  const handleFAQTap = useLaunchUrl(AQUA_ZENDESK_FAQ_URL);

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar title={t('commonContactSupport')} onBackPressed={() => navigation.goBack()} />

      <View style={styles.mainContent}>
        <View style={styles.gridContainer}>
          <MarketplaceTile
            icon={AquaIcon.zendesk}
            title={t('zendesk')}
            subtitle={t('zendeskSubtitle')}
            onTap={handleZendeskTap}
            style={styles.tile}
          />

          <MarketplaceTile
            icon={AquaIcon.faq}
            title={t('faqTitle')}
            subtitle={t('faqSubtitle')}
            onTap={handleFAQTap}
            style={styles.tile}
          />
        </View>
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  mainContent: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: AQUA_TOP_APP_BAR_CONTENT_TOP,
  },
  gridContainer: {
    flexDirection: 'row',
    gap: 16,
  },
  tile: {
    flex: 1,
    height: 163.5,
  },
});
