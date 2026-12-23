import React from 'react';
import { View, StyleSheet, FlatList } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAquaTheme } from '../../theme/theme';
import {
  AQUA_TOP_APP_BAR_CONTENT_TOP,
  AquaTopAppBar,
  AquaListItem,
  AquaCountryFlag,
  AquaRadio,
} from '../../components';
import { useAppNavigation } from '../../navigation';
import {
  useAppSettings,
  getVisibleLanguages,
  AppSettingKeys,
  useTranslation,
  applyLanguage,
} from '../../services';
import type { Language } from '../../services';

export const LanguageSettingsScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const { languageCode, setValue } = useAppSettings();

  const visibleLanguages = getVisibleLanguages();

  const handleSelectLanguage = async (language: Language) => {
    await applyLanguage(language.code);
    await setValue(AppSettingKeys.language, language.code);
    navigation.goBack();
  };

  const renderLanguageItem = ({ item, index }: { item: Language; index: number }) => (
    <AquaListItem
      title={item.name}
      subtitle={t(item.nameKey)}
      iconLeading={<AquaCountryFlag iso={item.flagIso} />}
      iconTrailing={<AquaRadio isSelected={item.code === languageCode} size="small" />}
      onTap={() => handleSelectLanguage(item)}
      showSeparator={index < visibleLanguages.length - 1}
      backgroundColor={theme.colors.surfacePrimary}
    />
  );

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar title={t('language')} onBackPressed={() => navigation.goBack()} />

      <View style={styles.mainContent}>
        <View
          style={[
            styles.listContainer,
            {
              backgroundColor: theme.colors.surfacePrimary,
              ...theme.boxShadow,
            },
          ]}
        >
          <FlatList
            data={visibleLanguages}
            renderItem={renderLanguageItem}
            keyExtractor={item => item.code}
            showsVerticalScrollIndicator={false}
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
  listContainer: {
    borderRadius: 8,
    overflow: 'hidden',
  },
});
