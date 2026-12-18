import React from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAquaTheme } from '../../theme/theme';
import type { ThemeMode, ThemeSkin } from '../../theme/theme';
import {
  AQUA_TOP_APP_BAR_CONTENT_TOP,
  AquaTopAppBar,
  AquaText,
  AquaRadio,
  AquaListItem,
  ThemeModeToggle,
  SkinSwatch,
  SkinSwatchColors,
} from '../../components';
import { useAppNavigation } from '../../navigation';
import {
  useApp,
  useWalletSettings,
  WalletSettingKeys,
  ThemeSkins,
  ThemeSkinLabelKeys,
  useTranslation,
} from '../../services';
import { logger } from '../../utils/logger';

const LOG_TAG = 'ThemeSettingsScreen';

export const ThemeSettingsScreen: React.FC = () => {
  const { theme, themeMode, themeSkin, setThemeMode, setThemeSkin } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const { currentWallet } = useApp();

  const walletId = currentWallet?.id ?? '';
  const { setValue } = useWalletSettings(walletId);

  if (!currentWallet) return null;

  const handleModeChange = async (mode: ThemeMode) => {
    setThemeMode(mode);
    try {
      await setValue(WalletSettingKeys.themeMode, mode);
    } catch (err) {
      logger.error(LOG_TAG, 'Failed to persist themeMode', err);
    }
  };

  const handleSkinSelect = async (skin: ThemeSkin) => {
    setThemeSkin(skin);
    try {
      await setValue(WalletSettingKeys.themeSkin, skin);
    } catch (err) {
      logger.error(LOG_TAG, 'Failed to persist themeSkin', err);
    }
  };

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar
        title={t('themesSettingsScreenTitle')}
        onBackPressed={() => navigation.goBack()}
      />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <ThemeModeToggle value={themeMode} onChange={handleModeChange} />

        <View style={{ height: theme.spacing.m2 }} />

        <View style={styles.skinsSection}>
          <AquaText.body1SemiBold text={t('themeSettingsSkins')} />
          <View
            style={[styles.settingsGroup, { backgroundColor: theme.colors.surfacePrimary }]}
            accessibilityRole="radiogroup"
            accessibilityLabel={t('themeSettingsSkinAccessibilityLabel')}
          >
            {ThemeSkins.map((skin, index) => (
              <React.Fragment key={skin}>
                {index > 0 && (
                  <View
                    style={[styles.divider, { backgroundColor: theme.colors.surfaceBackground }]}
                  />
                )}
                <AquaListItem
                  title={t(ThemeSkinLabelKeys[skin])}
                  iconLeading={<SkinSwatch colors={SkinSwatchColors[skin]} size={24} />}
                  iconTrailing={<AquaRadio isSelected={themeSkin === skin} size="small" />}
                  onTap={() => handleSkinSelect(skin)}
                  backgroundColor={theme.colors.surfacePrimary}
                />
              </React.Fragment>
            ))}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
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
    paddingHorizontal: 16,
    paddingTop: AQUA_TOP_APP_BAR_CONTENT_TOP,
  },
  skinsSection: {
    gap: 16,
  },
  settingsGroup: {
    borderRadius: 8,
    overflow: 'hidden',
  },
  divider: {
    height: 1,
    width: '100%',
  },
});
