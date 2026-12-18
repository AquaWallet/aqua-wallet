import React, { useCallback, useState } from 'react';
import { View, StyleSheet, Pressable } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import { useAquaTheme } from '../../theme/theme';
import { AquaTypography } from '../../theme/typography';
import { AquaQrCard } from '../../components/QrCode/AquaQrCard';
import { LnReceiveModeSwitcher } from '../../components/receive/LnReceiveModeSwitcher';
import {
  AquaAssetIcon,
  AquaCard,
  AquaIcon,
  AquaListItem,
  AquaText,
  LnAddressEditBottomSheet,
  useAquaToast,
} from '../../components';
import { Asset, AssetId, IS_LN_ADDRESS_EDIT_AVAILABLE, useTranslation } from '../../services';

const EDIT_ICON_SIZE = 18;

export interface ReceiveLightningAddressContentProps {
  lnAddress: string;
  onSwitchToInvoice: () => void;
}

export const ReceiveLightningAddressContent: React.FC<ReceiveLightningAddressContentProps> = ({
  lnAddress,
  onSwitchToInvoice,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const { showToast } = useAquaToast();
  const [showEditSheet, setShowEditSheet] = useState(false);

  const handleCopy = useCallback(() => {
    Clipboard.setString(lnAddress);
    showToast(t('lightningAddressCopied'));
  }, [lnAddress, showToast, t]);

  const handleEdit = useCallback(() => setShowEditSheet(true), []);

  return (
    <View style={styles.container}>
      <AquaText.body2
        text={t('receiveLightningAddressSubtitle')}
        color={theme.colors.textTertiary}
        textAlign="center"
      />
      <View style={{ height: theme.spacing.m2 }} />
      <AquaQrCard
        value={lnAddress}
        assetId={AssetId.LIGHTNING}
        onPress={handleCopy}
        textStyle={[
          AquaTypography.h5SemiBold,
          { lineHeight: undefined, color: theme.colors.accentBrand },
        ]}
        textBreakStrategy="simple"
        addressTrailing={
          IS_LN_ADDRESS_EDIT_AVAILABLE ? (
            <Pressable
              onPress={handleEdit}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={t('lnAddressEditTitle')}
            >
              <AquaIcon.edit size={EDIT_ICON_SIZE} color={theme.colors.textPrimary} />
            </Pressable>
          ) : undefined
        }
        footerContent={<LnReceiveModeSwitcher mode="address" onPress={onSwitchToInvoice} />}
      />
      <View style={{ height: theme.spacing.m2 }} />
      <AquaCard.surface borderRadius={8}>
        <AquaListItem
          title={t('network')}
          titleTrailing={t('lightning')}
          titleTrailingTextStyle={AquaTypography.body2SemiBold}
          iconLeading={<AquaAssetIcon asset={Asset.fromId(AssetId.LIGHTNING)} size={24} />}
        />
      </AquaCard.surface>

      {IS_LN_ADDRESS_EDIT_AVAILABLE && (
        <LnAddressEditBottomSheet
          visible={showEditSheet}
          currentUsername={lnAddress}
          onClose={() => setShowEditSheet(false)}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
