import React, { useCallback } from 'react';
import { View, StyleSheet, ViewStyle } from 'react-native';
import { AquaChip } from '../Chip/Chip';
import { AquaIcon } from '../Icon/AquaIcon';
import { useAquaTheme } from '../../theme/theme';
import { useAppNavigation, Routes } from '../../navigation';
import { useLightningAddress, AssetId, useTranslation } from '../../services';

export type LnReceiveMode = 'invoice' | 'address';

export interface LnReceiveModeSwitcherProps {
  mode: LnReceiveMode;
  onPress?: () => void;
  style?: ViewStyle;
}

export const LnReceiveModeSwitcher: React.FC<LnReceiveModeSwitcherProps> = ({
  mode,
  onPress,
  style,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const navigation = useAppNavigation();
  const lnAddress = useLightningAddress();

  const defaultPress = useCallback(() => {
    if (mode === 'invoice') {
      if (!lnAddress?.isActive) {
        navigation.navigate(Routes.LN_ADDRESS_GIFT);
        return;
      }
      navigation.replace(Routes.RECEIVE_ASSET, { assetId: AssetId.LIGHTNING });
      return;
    }
    navigation.navigate(Routes.RECEIVE_AMOUNT, { assetId: AssetId.LIGHTNING });
  }, [mode, lnAddress, navigation]);

  if (!lnAddress) {
    return null;
  }

  return (
    <View style={[styles.container, style]}>
      <AquaChip.accent
        label={
          mode === 'invoice'
            ? t('receiveLightningSwitchToAddress')
            : t('receiveLightningSwitchToInvoice')
        }
        icon={<AquaIcon.switching size={16} color={theme.colors.accentBrand} />}
        onTap={onPress ?? defaultPress}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
  },
});
