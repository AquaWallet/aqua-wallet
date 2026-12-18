import React, { useState, useCallback, useEffect, useRef } from 'react';
import { View, StyleSheet, Animated, ScrollView } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';
import { useAquaTheme } from '../../theme/theme';
import { AquaTypography } from '../../theme/typography';
import { AquaText } from '../Text/AquaText';
import { AquaCard } from '../Card/AquaCard';
import { AquaAssetIcon } from '../Icon/AquaAssetIcon';
import { AquaIcon } from '../Icon';
import { AquaListItem } from '../ListItem/AquaListItem';
import { AquaQrCard, AquaQrCardRef } from '../QrCode';
import { ReceiveBottomNav } from './ReceiveBottomNav';
import { useUtils, Asset, AssetId, useTranslation } from '../../services';

const HAPTIC_OPTIONS = {
  enableVibrateFallback: true,
  ignoreAndroidSystemSettings: false,
};

const TOAST_DURATION = 2000;

export interface LightningInvoiceQRProps {
  invoice: string;
  autoCopy?: boolean;
  amount: number;
  receiveAmount: number;
  onCancel?: () => void;
  footerContent?: React.ReactNode;
}

export const LightningInvoiceQR: React.FC<LightningInvoiceQRProps> = ({
  invoice,
  autoCopy,
  amount: _amount,
  receiveAmount,
  onCancel: _onCancel,
  footerContent,
}) => {
  const { theme } = useAquaTheme();
  const { format } = useUtils();
  const { t } = useTranslation();

  const toastOpacity = useRef(new Animated.Value(0)).current;
  const qrCardRef = useRef<AquaQrCardRef>(null);

  const [showToast, setShowToast] = useState(false);

  const formattedReceive = format.crypto(receiveAmount, Asset.fromId(AssetId.LBTC), undefined, {
    withTicker: true,
  });

  const showCopyToast = useCallback(() => {
    setShowToast(true);
    Animated.sequence([
      Animated.timing(toastOpacity, {
        toValue: 1,
        duration: 200,
        useNativeDriver: true,
      }),
      Animated.delay(TOAST_DURATION),
      Animated.timing(toastOpacity, {
        toValue: 0,
        duration: 200,
        useNativeDriver: true,
      }),
    ]).start(() => setShowToast(false));
  }, [toastOpacity]);

  // Haptic is opt-in so auto-copy can stay silent.
  const copyInvoice = useCallback(
    (withHaptic: boolean) => {
      Clipboard.setString(invoice);
      if (withHaptic) {
        ReactNativeHapticFeedback.trigger('notificationSuccess', HAPTIC_OPTIONS);
      }
      showCopyToast();
    },
    [invoice, showCopyToast],
  );

  const handleCopy = useCallback(() => copyInvoice(true), [copyInvoice]);

  const autoCopiedRef = useRef(false);
  useEffect(() => {
    if (autoCopy && invoice && !autoCopiedRef.current) {
      autoCopiedRef.current = true;
      copyInvoice(false);
    }
  }, [autoCopy, invoice, copyInvoice]);

  const handleCaptureQR = useCallback(async () => {
    return (await qrCardRef.current?.capture()) ?? null;
  }, []);

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <AquaText.body2Medium
          text={t('assetsReceiveLightningQRSubtitle')}
          style={{ ...styles.warningText, color: theme.colors.textTertiary }}
        />

        <AquaQrCard
          ref={qrCardRef}
          value={invoice}
          assetId={AssetId.LIGHTNING}
          onPress={handleCopy}
          truncate={true}
          truncateLength={80}
          footerContent={footerContent}
        />

        <AquaCard.surface style={styles.infoCard}>
          {/* Network Row - non-interactive (no network switching from QR view) */}
          <AquaListItem
            title={t('network')}
            titleTrailing={t('lightning')}
            titleTrailingTextStyle={AquaTypography.body2SemiBold}
            iconLeading={<AquaAssetIcon asset={Asset.fromId(AssetId.LIGHTNING)} size={24} />}
          />

          <View style={[styles.divider, { backgroundColor: theme.colors.surfaceBackground }]} />

          {/* The amount row is deliberately not tappable: the invoice is already issued. */}
          <AquaListItem
            title={t('amount')}
            subtitle={formattedReceive}
            iconLeading={<AquaIcon.edit size={24} color={theme.colors.textSecondary} />}
          />
        </AquaCard.surface>

        <View style={styles.spacer} />

        {showToast && (
          <Animated.View
            style={[
              styles.toast,
              {
                backgroundColor: theme.colors.glassInverse,
                opacity: toastOpacity,
              },
            ]}
          >
            <AquaIcon.copy size={18} color={theme.colors.textInverse} />
            <View style={{ width: 8 }} />
            <AquaText.body2Medium
              text={t('lightningInvoiceCopied')}
              style={{ color: theme.colors.textInverse }}
            />
          </Animated.View>
        )}
      </ScrollView>

      <View style={styles.bottomNav}>
        <ReceiveBottomNav shareValue={invoice} onCopy={handleCopy} onCaptureQR={handleCaptureQR} />
      </View>
    </View>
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
    paddingTop: 10,
    gap: 24,
    flexGrow: 1,
  },
  warningText: {
    textAlign: 'center',
  },
  infoCard: {
    overflow: 'hidden',
    padding: 0,
  },
  divider: {
    height: 1,
    width: '100%',
  },
  spacer: {
    flex: 1,
    minHeight: 24,
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 300,
    alignSelf: 'center',
  },
  bottomNav: {
    paddingTop: 8,
    paddingBottom: 8,
  },
});
