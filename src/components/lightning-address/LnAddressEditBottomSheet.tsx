import React from 'react';
import { View, StyleSheet, ActivityIndicator } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { AquaBottomSheet, AquaTextField, AquaButton, AquaListItem, AquaIcon } from '..';
import { useAppNavigation, Routes } from '../../navigation';
import {
  AQUA_NET_DOMAIN,
  Asset,
  AssetId,
  LN_USERNAME_MAX_LENGTH,
  useLnAddressEdit,
  useTranslation,
  useUtils,
} from '../../services';

interface Props {
  visible: boolean;
  currentUsername: string;
  onClose: () => void;
}

export const LnAddressEditBottomSheet: React.FC<Props> = ({
  visible,
  currentUsername,
  onClose,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const navigation = useAppNavigation();
  const { format } = useUtils();

  const {
    inputUsername,
    isCheckingAvailability,
    isNextEnabled,
    unavailabilityReason,
    availabilityCheckFailed,
    product,
    isLoadingProduct,
    setUsername,
  } = useLnAddressEdit(currentUsername);

  const handleNext = () => {
    onClose();
    navigation.navigate(Routes.LN_ADDRESS_EDIT, { username: inputUsername.trim() });
  };

  const feeLbtc =
    product != null
      ? format.crypto(product.lbtcSatsPrice, Asset.fromId(AssetId.LBTC), undefined, {
          withTicker: true,
        })
      : null;
  const feeUsd =
    product != null
      ? format.crypto(product.usdtBaseUnitsPrice, Asset.fromId(AssetId.USDT_LIQUID), undefined, {
          withTicker: true,
          decimalPlaces: 2,
        })
      : null;

  return (
    <AquaBottomSheet
      visible={visible}
      onClose={onClose}
      title={t('lnAddressEditTitle')}
      subtitle={t('lnAddressEditBottomSheetSubtitle')}
    >
      <View style={styles.container}>
        <AquaTextField
          label={t('lnAddressEditYourAddress')}
          value={inputUsername}
          onChangeText={setUsername}
          autoCapitalize="none"
          autoCorrect={false}
          trailingSuffix={AQUA_NET_DOMAIN}
          maxLength={LN_USERNAME_MAX_LENGTH}
          showClearInputButton={true}
          trailingIcon={
            isCheckingAvailability ? (
              <ActivityIndicator size="small" color={theme.colors.textSecondary} />
            ) : isNextEnabled ? (
              <AquaIcon.checkCircle size={20} color={theme.colors.accentSuccess} />
            ) : (
              <View style={styles.trailingIconPlaceholder} />
            )
          }
          error={unavailabilityReason !== null || availabilityCheckFailed}
          assistiveText={
            availabilityCheckFailed
              ? t('lnAddressEditCheckFailed')
              : unavailabilityReason === 'taken'
              ? t('lnAddressEditUnavailableTaken')
              : unavailabilityReason === 'brand'
              ? t('lnAddressEditUnavailableBrand')
              : unavailabilityReason === 'format'
              ? t('lnAddressEditUnavailableFormat')
              : isNextEnabled
              ? t('lnAddressEditAvailable')
              : undefined
          }
          assistiveTextColor={
            availabilityCheckFailed || unavailabilityReason !== null
              ? theme.colors.accentDanger
              : isNextEnabled
              ? theme.colors.accentSuccess
              : undefined
          }
        />

        <View style={{ height: theme.spacing.m2 }} />

        <AquaListItem
          title={t('totalFees')}
          titleTrailing={isLoadingProduct ? '-' : feeUsd ?? '-'}
          subtitleTrailing={isLoadingProduct ? '-' : feeLbtc ?? '-'}
          backgroundColor={theme.colors.surfacePrimary}
        />

        <View style={{ height: theme.spacing.m2 }} />

        <AquaButton.primary text={t('next')} onPress={handleNext} disabled={!isNextEnabled} />
      </View>
    </AquaBottomSheet>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingBottom: 32,
    paddingHorizontal: 16,
  },
  trailingIconPlaceholder: {
    width: 20,
    height: 20,
  },
});
