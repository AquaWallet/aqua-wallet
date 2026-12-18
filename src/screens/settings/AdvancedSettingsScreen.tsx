import React, { Fragment, useRef, useState } from 'react';
import { View, StyleSheet, Alert, ActivityIndicator, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import RNFS from 'react-native-fs';
import Share from 'react-native-share';
import { useAquaTheme } from '../../theme/theme';
import {
  AQUA_TOP_APP_BAR_CONTENT_TOP,
  AquaTopAppBar,
  AquaListItem,
  AquaIcon,
  AquaDivider,
  AquaToggle,
} from '../../components';
import { useAppNavigation, Routes } from '../../navigation';
import { useAppSettings, AppSettingKeys, useTranslation } from '../../services';
import { logger } from '../../utils/logger';

const LOG_TAG = 'AdvancedSettings';

type AdvancedItem = {
  key: string;
  title: string;
  iconLeading: React.ReactNode;
  iconTrailing: React.ReactNode;
  onTap?: () => void;
};

export const AdvancedSettingsScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const { directPegInEnabled, setValue } = useAppSettings();
  const [isExporting, setIsExporting] = useState(false);

  // Hidden 5-tap unlock on the title reveals the experimental features entry.
  const tapCountRef = useRef(0);
  const [showExperimental, setShowExperimental] = useState(false);

  const handleTitlePress = () => {
    tapCountRef.current += 1;
    if (tapCountRef.current >= 5) {
      setShowExperimental(true);
    }
  };

  const handleExportLogs = async () => {
    setIsExporting(true);
    try {
      const logText = logger.getHistory();
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const fileName = `aqua_logs_${timestamp}.txt`;
      const filePath = `${RNFS.TemporaryDirectoryPath}/${fileName}`;

      await RNFS.writeFile(filePath, logText, 'utf8');

      await Share.open({
        url: `file://${filePath}`,
        type: 'application/octet-stream',
        title: t('exportAndShareLogs'),
      });
    } catch (error: unknown) {
      // User cancelled share sheet — not an error
      if (error instanceof Error && error.message.includes('User did not share')) {
        return;
      }
      logger.error(LOG_TAG, 'Failed to export logs', error);
      Alert.alert(t('error'), t('advancedSettingsExportLogsError'));
    } finally {
      setIsExporting(false);
    }
  };

  const iconColor = theme.colors.textSecondary;
  const trailingChevron = <AquaIcon.chevronForward size={18} color={iconColor} />;

  const items: AdvancedItem[] = [
    {
      key: 'directPegIn',
      title: t('directPegIn'),
      iconLeading: <AquaIcon.pegIn size={24} color={iconColor} />,
      iconTrailing: (
        <AquaToggle
          value={directPegInEnabled}
          onValueChange={v => setValue(AppSettingKeys.directPegInEnabled, String(v))}
        />
      ),
    },
    {
      key: 'bitcoinChip',
      title: t('bitcoinChip'),
      iconLeading: <AquaIcon.pokerChip size={24} color={iconColor} />,
      iconTrailing: trailingChevron,
      onTap: () => navigation.navigate(Routes.POKERCHIP),
    },
    {
      key: 'btcPay',
      title: t('btcPayServer'),
      iconLeading: <AquaIcon.btcPay size={24} color={iconColor} />,
      iconTrailing: trailingChevron,
      onTap: () => navigation.navigate(Routes.BTCPAY_SERVER),
    },
    {
      key: 'exportLogs',
      title: t('exportAndShareLogs'),
      iconLeading: isExporting ? (
        <ActivityIndicator size={24} color={iconColor} />
      ) : (
        <AquaIcon.export size={24} color={iconColor} />
      ),
      iconTrailing: trailingChevron,
      onTap: isExporting ? undefined : handleExportLogs,
    },
    ...(showExperimental
      ? [
          {
            key: 'experimental',
            title: t('experimental'),
            iconLeading: <AquaIcon.experimental size={24} color={iconColor} />,
            iconTrailing: trailingChevron,
            onTap: () => navigation.navigate(Routes.EXPERIMENTAL_FEATURES),
          },
        ]
      : []),
  ];

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <TouchableOpacity onPress={handleTitlePress} activeOpacity={1}>
        <AquaTopAppBar
          title={t('settingsScreenSectionAdvanced')}
          onBackPressed={() => navigation.goBack()}
        />
      </TouchableOpacity>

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
          {items.map((item, i) => (
            <Fragment key={item.key}>
              <AquaListItem
                title={item.title}
                iconLeading={item.iconLeading}
                iconTrailing={item.iconTrailing}
                onTap={item.onTap}
                backgroundColor={theme.colors.surfacePrimary}
              />
              {i < items.length - 1 && <AquaDivider color={theme.colors.surfaceBackground} />}
            </Fragment>
          ))}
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
