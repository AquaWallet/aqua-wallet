import React, { useEffect, useMemo, useState } from 'react';
import { View, StyleSheet, FlatList } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAquaTheme } from '../../theme/theme';
import {
  AQUA_TOP_APP_BAR_CONTENT_TOP,
  AquaTopAppBar,
  AquaListItem,
  AquaRadio,
  AquaBottomSheet,
  AquaTextField,
  AquaButton,
  AquaText,
} from '../../components';
import { useAppNavigation } from '../../navigation';
import {
  useApp,
  useAppSettings,
  AppSettingKeys,
  useTranslation,
  ElectrumVerificationError,
  NetworkReconnectPhase,
  diffElectrumWipeTargets,
} from '../../services';
import { logger } from '../../utils/logger';
import {
  getElectrumAtLeastOneUrlError,
  getElectrumUrlValidationError,
} from './electrumServerValidation';
import { NETWORK_RECONNECT_PHASE_LABEL_KEYS } from '../shared';

const LOG_TAG = 'ElectrumServerSettingsScreen';

type ElectrumOption = {
  id: 'default' | 'personal';
  label: string;
  subtitle: string;
};

type ElectrumOperationPhase =
  | 'idle'
  | 'savingSettings'
  | NetworkReconnectPhase
  | 'rollingBackSettings'
  | 'restoringConnection';

const PHASE_LABEL_KEYS: Record<Exclude<ElectrumOperationPhase, 'idle'>, string> = {
  savingSettings: 'electrumServerSavingSettings',
  ...NETWORK_RECONNECT_PHASE_LABEL_KEYS,
  rollingBackSettings: 'electrumServerRollingBackSettings',
  restoringConnection: 'electrumServerRestoringConnection',
};

function getPhaseLabel(
  phase: Exclude<ElectrumOperationPhase, 'idle'>,
  translate: (key: string) => string,
): string {
  return translate(PHASE_LABEL_KEYS[phase]);
}

function setConnectErrors(
  error: unknown,
  btcTrimmed: string,
  liquidTrimmed: string,
  connectFailedMessage: string,
  setBtcError: (value: string) => void,
  setLiquidError: (value: string) => void,
): void {
  if (error instanceof ElectrumVerificationError) {
    if (error.network === 'bitcoin' && btcTrimmed) {
      setBtcError(connectFailedMessage);
      return;
    }
    if ((error.network === 'liquid' || error.network === 'lwk') && liquidTrimmed) {
      setLiquidError(connectFailedMessage);
      return;
    }
  }

  if (btcTrimmed && liquidTrimmed) {
    setBtcError(connectFailedMessage);
    setLiquidError(connectFailedMessage);
    return;
  }

  if (btcTrimmed) {
    setBtcError(connectFailedMessage);
    return;
  }

  if (liquidTrimmed) {
    setLiquidError(connectFailedMessage);
  }
}

export const ElectrumServerSettingsScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const { reconnectNetworks } = useApp();
  const {
    customElectrumServerEnabled,
    customElectrumServerBtcUrl,
    customElectrumServerLiquidUrl,
    setValue,
    clearCustomElectrumUrls,
  } = useAppSettings();

  const electrumOptions = useMemo<ElectrumOption[]>(
    () => [
      {
        id: 'default',
        label: t('defaultElectrumServer'),
        subtitle: t('electrumServerBlockstreamSubtitle'),
      },
      {
        id: 'personal',
        label: t('electrumServerPersonalLabel'),
        subtitle: t('electrumServerCustomServerSubtitle'),
      },
    ],
    [t],
  );

  const selectedId = customElectrumServerEnabled ? 'personal' : 'default';

  const [sheetVisible, setSheetVisible] = useState(false);
  const [btcUrl, setBtcUrl] = useState('');
  const [liquidUrl, setLiquidUrl] = useState('');
  const [btcError, setBtcError] = useState('');
  const [liquidError, setLiquidError] = useState('');
  const [screenError, setScreenError] = useState('');
  const [phase, setPhase] = useState<ElectrumOperationPhase>('idle');

  const isBusy = phase !== 'idle';
  const phaseLabel = isBusy ? getPhaseLabel(phase, t) : null;

  useEffect(() => {
    navigation.setOptions({ gestureEnabled: !isBusy });

    if (!isBusy) {
      return;
    }

    return navigation.addListener('beforeRemove', e => {
      e.preventDefault();
    });
  }, [isBusy, navigation]);

  const openSheet = () => {
    setBtcUrl(customElectrumServerEnabled ? customElectrumServerBtcUrl : '');
    setLiquidUrl(customElectrumServerEnabled ? customElectrumServerLiquidUrl : '');
    setBtcError('');
    setLiquidError('');
    setScreenError('');
    setSheetVisible(true);
  };

  const handleSelect = async (option: ElectrumOption) => {
    if (isBusy) {
      return;
    }

    if (option.id === 'personal') {
      openSheet();
      return;
    }

    // Already on Default — avoid re-wiping the GDK cache and restarting the
    // rescan for a no-op selection.
    if (!customElectrumServerEnabled) {
      return;
    }

    const wipeGdkCache = diffElectrumWipeTargets(
      {
        enabled: customElectrumServerEnabled,
        btcUrl: customElectrumServerBtcUrl,
        liquidUrl: customElectrumServerLiquidUrl,
      },
      { enabled: false, btcUrl: '', liquidUrl: '' },
    );

    setPhase('savingSettings');
    setScreenError('');
    try {
      await clearCustomElectrumUrls();
      await setValue(AppSettingKeys.customElectrumServerEnabled, 'false');
      await reconnectNetworks({ onPhase: setPhase, wipeGdkCache });
      setPhase('idle');
    } catch (e) {
      logger.error(LOG_TAG, 'Failed to reconnect to default Electrum server:', e);
      setScreenError(t('electrumServerConnectFailed'));
      setPhase('idle');
    }
  };

  const handleConfirm = async () => {
    const btcTrimmed = btcUrl.trim();
    const liquidTrimmed = liquidUrl.trim();

    const btcValidationError = getElectrumUrlValidationError(btcTrimmed);
    const liquidValidationError = getElectrumUrlValidationError(liquidTrimmed);
    setBtcError(btcValidationError ?? '');
    setLiquidError(liquidValidationError ?? '');
    if (btcValidationError || liquidValidationError) {
      return;
    }

    const atLeastOneError = getElectrumAtLeastOneUrlError(btcTrimmed, liquidTrimmed);
    if (atLeastOneError) {
      setBtcError(atLeastOneError);
      return;
    }

    // Nothing actually changed — avoid re-wiping the GDK cache and restarting
    // the rescan for a no-op re-confirmation of the already-active config.
    if (
      customElectrumServerEnabled &&
      btcTrimmed === customElectrumServerBtcUrl &&
      liquidTrimmed === customElectrumServerLiquidUrl
    ) {
      setSheetVisible(false);
      return;
    }

    const previous = {
      enabled: customElectrumServerEnabled,
      btcUrl: customElectrumServerBtcUrl,
      liquidUrl: customElectrumServerLiquidUrl,
    };

    // Same set of changed network(s) applies to both the forward save and the
    // rollback-on-failure reconnect below, since rollback undoes this exact change.
    const wipeGdkCache = diffElectrumWipeTargets(previous, {
      enabled: true,
      btcUrl: btcTrimmed,
      liquidUrl: liquidTrimmed,
    });

    setPhase('savingSettings');
    setBtcError('');
    setLiquidError('');
    setScreenError('');

    try {
      await setValue(AppSettingKeys.customElectrumServerBtcUrl, btcTrimmed);
      await setValue(AppSettingKeys.customElectrumServerLiquidUrl, liquidTrimmed);
      await setValue(AppSettingKeys.customElectrumServerEnabled, 'true');
      await reconnectNetworks({ onPhase: setPhase, wipeGdkCache });
      setSheetVisible(false);
      setPhase('idle');
    } catch (e) {
      logger.error(LOG_TAG, 'Failed to connect to custom Electrum server:', e);

      setConnectErrors(
        e,
        btcTrimmed,
        liquidTrimmed,
        t('electrumServerConnectFailed'),
        setBtcError,
        setLiquidError,
      );

      setPhase('rollingBackSettings');
      try {
        await setValue(AppSettingKeys.customElectrumServerBtcUrl, previous.btcUrl);
        await setValue(AppSettingKeys.customElectrumServerLiquidUrl, previous.liquidUrl);
        await setValue(
          AppSettingKeys.customElectrumServerEnabled,
          previous.enabled ? 'true' : 'false',
        );
      } catch (rollbackError) {
        logger.error(LOG_TAG, 'Failed to roll back custom Electrum settings:', rollbackError);
        setScreenError(t('electrumServerConnectFailed'));
        setPhase('idle');
        return;
      }

      setPhase('restoringConnection');
      void reconnectNetworks({ onPhase: setPhase, wipeGdkCache })
        .catch(rollbackError => {
          logger.error(LOG_TAG, 'Failed to recover after bad custom Electrum URL:', rollbackError);
        })
        .finally(() => setPhase('idle'));
    }
  };

  const renderItem = ({ item, index }: { item: ElectrumOption; index: number }) => (
    <AquaListItem
      title={item.label}
      subtitleTrailing={item.subtitle}
      iconTrailing={<AquaRadio isSelected={item.id === selectedId} size="small" />}
      onTap={() => handleSelect(item)}
      showSeparator={index < electrumOptions.length - 1}
      backgroundColor={theme.colors.surfacePrimary}
    />
  );

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar
        title={t('electrumServer')}
        showBackButton={!isBusy}
        onBackPressed={() => navigation.goBack()}
      />

      <View style={styles.mainContent}>
        {screenError ? (
          <AquaText.body2
            text={screenError}
            color={theme.colors.accentDanger}
            style={styles.screenError}
          />
        ) : null}

        {phaseLabel && !sheetVisible ? (
          <AquaText.body2
            text={phaseLabel}
            color={theme.colors.textSecondary}
            style={styles.phaseStatus}
          />
        ) : null}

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
            data={electrumOptions}
            renderItem={renderItem}
            keyExtractor={item => item.id}
            showsVerticalScrollIndicator={false}
          />
        </View>
      </View>

      <AquaBottomSheet
        visible={sheetVisible}
        onClose={() => !isBusy && setSheetVisible(false)}
        title={t('customElectrumServer')}
        keyboardAvoidance="padding"
        scrollableContent
        footer={
          <View style={styles.sheetFooter}>
            <AquaButton.primary
              text={t('confirm')}
              onPress={handleConfirm}
              isLoading={isBusy}
              disabled={isBusy}
            />
          </View>
        }
      >
        <View style={styles.sheetContent}>
          <AquaText.body2
            text={t('electrumServerCustomSheetWarning')}
            color={theme.colors.accentWarning}
            style={styles.warning}
          />

          <View style={styles.input}>
            <AquaTextField
              label={t('electrumServerBitcoinUrlOptional')}
              value={btcUrl}
              onChangeText={setBtcUrl}
              showClearInputButton
              error={!!btcError}
              assistiveText={btcError || undefined}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              debounceTime={0}
              enabled={!isBusy}
            />
          </View>

          <View style={styles.input}>
            <AquaTextField
              label={t('electrumServerLiquidUrlOptional')}
              value={liquidUrl}
              onChangeText={setLiquidUrl}
              showClearInputButton
              error={!!liquidError}
              assistiveText={liquidError || undefined}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              debounceTime={0}
              enabled={!isBusy}
            />
          </View>

          {phaseLabel ? (
            <AquaText.body2
              text={phaseLabel}
              color={theme.colors.textSecondary}
              style={styles.phaseStatus}
            />
          ) : null}
        </View>
      </AquaBottomSheet>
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
  screenError: {
    marginBottom: 12,
  },
  phaseStatus: {
    marginBottom: 12,
    textAlign: 'center',
  },
  listContainer: {
    borderRadius: 8,
    overflow: 'hidden',
  },
  sheetContent: {
    paddingHorizontal: 16,
  },
  sheetFooter: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 24,
  },
  warning: {
    marginBottom: 16,
  },
  input: {
    marginBottom: 12,
  },
});
