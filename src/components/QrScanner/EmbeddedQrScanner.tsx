import React from 'react';
import { Linking, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Camera } from 'react-native-vision-camera';
import { useTranslation } from '../../services';
import { AquaPrimitiveColors } from '../../theme/colors';
import { useAquaTheme } from '../../theme/theme';
import { AquaParagraphLineHeight } from '../../theme/typography';
import { AquaButton } from '../Button/AquaButton';
import { AquaText } from '../Text/AquaText';
import type { UseQrCameraResult } from './useQrCamera';

const EMBEDDED_SCANNER_RADIUS = 16;

export type QrCameraUnavailableReason = 'permissionDenied' | 'noDevice';

export interface EmbeddedQrScannerProps {
  camera: UseQrCameraResult;
  renderUnavailable: (reason: QrCameraUnavailableReason) => React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

export const EmbeddedQrScanner: React.FC<EmbeddedQrScannerProps> = ({
  camera,
  renderUnavailable,
  style,
}) => {
  const { device, permission, isActive, codeScanner, torch } = camera;

  if (permission === 'denied') {
    return <View style={[styles.box, style]}>{renderUnavailable('permissionDenied')}</View>;
  }

  if (permission === 'granted' && !device) {
    return <View style={[styles.box, style]}>{renderUnavailable('noDevice')}</View>;
  }

  return (
    <View style={[styles.box, styles.cameraBackdrop, style]}>
      {permission === 'granted' && device ? (
        <Camera
          style={StyleSheet.absoluteFill}
          device={device}
          isActive={isActive}
          codeScanner={codeScanner}
          torch={torch}
          // SurfaceView (the default) cannot be clipped to the rounded box.
          androidPreviewViewType="texture-view"
        />
      ) : null}
    </View>
  );
};

export const CameraUnavailableCard: React.FC<{ reason: QrCameraUnavailableReason }> = ({
  reason,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.surfaceSecondary,
          borderColor: theme.colors.surfaceBorderSecondary,
        },
      ]}
    >
      {reason === 'permissionDenied' ? (
        <>
          <View style={styles.cardText}>
            <AquaText.body1SemiBold text={t('qrScannerCameraPermissionTitle')} textAlign="center" />
            <AquaText.body2
              text={t('qrScannerCameraPermissionMessage')}
              textAlign="center"
              style={{
                color: theme.colors.textSecondary,
                lineHeight: AquaParagraphLineHeight.body2,
              }}
            />
          </View>
          <AquaButton.secondary text={t('openSettings')} onPress={() => Linking.openSettings()} />
        </>
      ) : (
        <AquaText.body1SemiBold text={t('notAvailableRightNow')} textAlign="center" />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  box: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: EMBEDDED_SCANNER_RADIUS,
    overflow: 'hidden',
  },
  cameraBackdrop: {
    backgroundColor: AquaPrimitiveColors.black,
  },
  card: {
    flex: 1,
    justifyContent: 'center',
    padding: 24,
    gap: 24,
    borderWidth: 1,
    borderRadius: EMBEDDED_SCANNER_RADIUS,
  },
  cardText: {
    gap: 8,
  },
});
