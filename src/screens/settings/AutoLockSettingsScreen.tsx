import React from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAquaTheme } from '../../theme/theme';
import {
  AQUA_TOP_APP_BAR_CONTENT_TOP,
  AquaListItem,
  AquaRadio,
  AquaTopAppBar,
} from '../../components';
import { useAppNavigation } from '../../navigation';
import {
  useAppSettings,
  AppSettingKeys,
  AutoLockDurations,
  useTranslation,
  useUtils,
} from '../../services';
import type { AutoLockDuration } from '../../services';
import { logger } from '../../utils/logger';

const LOG_TAG = 'AutoLockSettingsScreen';

export const AutoLockSettingsScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const { autoLockDuration, setValue } = useAppSettings();
  const { date } = useUtils();

  const handleSelect = async (duration: AutoLockDuration) => {
    try {
      await setValue(AppSettingKeys.autoLockDuration, String(duration));
      navigation.goBack();
    } catch (err) {
      logger.error(LOG_TAG, 'Failed to persist autoLockDuration', err);
    }
  };

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar title={t('autoLockSettingsTitle')} onBackPressed={() => navigation.goBack()} />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View
          style={[
            styles.listContainer,
            {
              backgroundColor: theme.colors.surfacePrimary,
              ...theme.boxShadow,
            },
          ]}
        >
          {AutoLockDurations.map((duration, index) => (
            <AquaListItem
              key={duration}
              title={date.autoLockDuration(duration)}
              iconTrailing={<AquaRadio isSelected={duration === autoLockDuration} size="small" />}
              onTap={() => handleSelect(duration)}
              showSeparator={index < AutoLockDurations.length - 1}
            />
          ))}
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
    padding: 16,
    paddingTop: AQUA_TOP_APP_BAR_CONTENT_TOP,
  },
  listContainer: {
    borderRadius: 8,
    overflow: 'hidden',
  },
});
