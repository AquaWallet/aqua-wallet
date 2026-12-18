import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Share from 'react-native-share';
import RNFS from 'react-native-fs';
import { useAquaTheme } from '../../theme/theme';
import { surfaceShadow } from '../../theme/shadow';
import { spacing } from '../../theme/spacing';
import { AquaIcon } from '../Icon/AquaIcon';
import { AquaBottomSheet } from '../BottomSheet/AquaBottomSheet';
import { AquaListItem } from '../ListItem/AquaListItem';
import { useAquaToast } from '../Toast/AquaToastProvider';
import { useTranslation } from '../../services';
import { logger } from '../../utils/logger';

const LOG_TAG = 'ShareBottomSheet';

// Figma: 32 dp gap to the home indicator + 13 dp indicator area.
const CARD_TO_SHEET_BOTTOM = 45;

export interface ShareBottomSheetProps {
  visible: boolean;
  onClose: () => void;
  shareValue: string;
  /** Base64 PNG string, or null on capture error. */
  onCaptureQR?: () => Promise<string | null>;
}

export const ShareBottomSheet: React.FC<ShareBottomSheetProps> = ({
  visible,
  onClose,
  shareValue,
  onCaptureQR,
}) => {
  const { theme } = useAquaTheme();
  const insets = useSafeAreaInsets();
  const { showToast } = useAquaToast();
  const { t } = useTranslation();

  const handleShareAddress = async () => {
    logger.log(LOG_TAG, 'Sharing address as text');
    try {
      await Share.open({ message: shareValue, title: t('shareAddress') });
    } catch (error: unknown) {
      if (error instanceof Error ? error.message !== 'User did not share' : true) {
        logger.error(LOG_TAG, 'Failed to share address:', error);
      }
    } finally {
      onClose();
    }
  };

  const handleShareImage = async () => {
    logger.log(LOG_TAG, 'Sharing QR as image');
    if (!onCaptureQR) return;

    try {
      const base64Image = await onCaptureQR();
      if (!base64Image) {
        showToast(t('shareFailedToCaptureQr'));
        onClose();
        return;
      }

      const filePath = `${RNFS.CachesDirectoryPath}/qr_${Date.now()}.png`;
      await RNFS.writeFile(filePath, base64Image, 'base64');

      await Share.open({
        url: `file://${filePath}`,
        type: 'image/png',
        title: t('shareQrCode'),
      });
    } catch (error: unknown) {
      if (error instanceof Error ? error.message !== 'User did not share' : true) {
        logger.error(LOG_TAG, 'Failed to share QR image:', error);
        showToast(t('receiveAssetScreenCopyAddressOptionImageError'));
      }
    } finally {
      onClose();
    }
  };

  return (
    <AquaBottomSheet visible={visible} onClose={onClose} title={t('share')}>
      {/* Shadow and corner clipping sit on separate views: iOS drops the shadow */}
      <View
        style={[
          styles.cardShadow,
          {
            backgroundColor: theme.colors.surfacePrimary,
            marginBottom: Math.max(0, CARD_TO_SHEET_BOTTOM - insets.bottom),
          },
        ]}
      >
        <View style={styles.card}>
          <AquaListItem
            title={t('shareAddress')}
            iconLeading={<AquaIcon.qrIcon color={theme.colors.textSecondary} size={24} />}
            iconTrailing={<AquaIcon.chevronForward color={theme.colors.textSecondary} size={18} />}
            onTap={handleShareAddress}
            showSeparator={!!onCaptureQR}
          />
          {onCaptureQR && (
            <AquaListItem
              title={t('receiveAssetScreenCopyAddressOptionImage')}
              iconLeading={<AquaIcon.image color={theme.colors.textSecondary} size={24} />}
              iconTrailing={
                <AquaIcon.chevronForward color={theme.colors.textSecondary} size={18} />
              }
              onTap={handleShareImage}
            />
          )}
        </View>
      </View>
    </AquaBottomSheet>
  );
};

const styles = StyleSheet.create({
  cardShadow: {
    marginHorizontal: spacing.m1,
    borderRadius: spacing.s,
    ...surfaceShadow,
  },
  card: {
    borderRadius: spacing.s,
    overflow: 'hidden',
  },
});
