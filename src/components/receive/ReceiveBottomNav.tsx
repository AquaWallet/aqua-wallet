import React, { useState } from 'react';
import { View, StyleSheet, TouchableOpacity } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { useTranslation } from '../../services';
import { AquaText } from '../Text/AquaText';
import { AquaIcon } from '../Icon/AquaIcon';
import { ShareBottomSheet } from './ShareBottomSheet';

export interface ReceiveBottomNavProps {
  shareValue: string;
  onCopy?: () => void;
  onCaptureQR?: () => Promise<string | null>;
}

interface IconButtonProps {
  title: string;
  icon: React.ReactNode;
  onTap?: () => void;
  disabled?: boolean;
}

const IconButton: React.FC<IconButtonProps> = ({ title, icon, onTap, disabled = false }) => {
  return (
    <TouchableOpacity
      onPress={onTap}
      disabled={disabled || !onTap}
      activeOpacity={0.7}
      style={styles.iconButton}
    >
      <View style={[styles.iconButtonContent, disabled && styles.disabled]}>
        {icon}
        <AquaText.caption2SemiBold text={title} style={styles.iconButtonText} />
      </View>
    </TouchableOpacity>
  );
};

export const ReceiveBottomNav: React.FC<ReceiveBottomNavProps> = ({
  shareValue,
  onCopy,
  onCaptureQR,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const [showShareSheet, setShowShareSheet] = useState(false);

  const isDisabled = !shareValue;

  const handleSharePress = () => {
    setShowShareSheet(true);
  };

  return (
    <>
      <View style={styles.container}>
        <View style={styles.buttonContainer}>
          <IconButton
            title={t('share')}
            icon={<AquaIcon.share color={theme.colors.textPrimary} size={24} />}
            onTap={handleSharePress}
            disabled={isDisabled}
          />
        </View>
        <View style={styles.buttonContainer}>
          <IconButton
            title={t('receiveAssetScreenCopyAddressButton')}
            icon={<AquaIcon.copy color={theme.colors.textPrimary} size={24} />}
            onTap={onCopy}
            disabled={isDisabled}
          />
        </View>
      </View>

      <ShareBottomSheet
        visible={showShareSheet}
        onClose={() => setShowShareSheet(false)}
        shareValue={shareValue}
        onCaptureQR={onCaptureQR}
      />
    </>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 24,
    paddingHorizontal: 24,
  },
  buttonContainer: {
    flex: 1,
    alignItems: 'center',
  },
  iconButton: {
    alignItems: 'center',
    padding: 2,
  },
  iconButtonContent: {
    alignItems: 'center',
  },
  iconButtonText: {
    marginTop: 4,
  },
  disabled: {
    opacity: 0.5,
  },
});
