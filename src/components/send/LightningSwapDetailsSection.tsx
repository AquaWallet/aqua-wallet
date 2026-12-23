import React, { useState } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { getLnProviderName, LnSwapKind, useTranslation } from '../../services';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';
import { AquaCard } from '../Card/AquaCard';
import { AquaIcon } from '../Icon';
import { AquaInfoSheet } from '../InfoSheet/AquaInfoSheet';
import { AquaListItem } from '../ListItem/AquaListItem';
import { AquaText } from '../Text/AquaText';

export const LightningSwapDetailsSection: React.FC = () => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const [isInfoVisible, setInfoVisible] = useState(false);

  const closeInfo = () => setInfoVisible(false);

  return (
    <>
      <View style={styles.header}>
        <AquaText.body1SemiBold text={t('lightningSwapDetails')} />
        <TouchableOpacity
          onPress={() => setInfoVisible(true)}
          hitSlop={spacing.s}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={t('lightningSwapInfoTitle')}
        >
          <AquaIcon.infoCircle size={20} color={theme.colors.textPrimary} />
        </TouchableOpacity>
      </View>

      <View style={styles.spacer} />

      <AquaCard.surface borderRadius={8} elevation={0}>
        <AquaListItem
          title={t('provider')}
          subtitleTrailing={getLnProviderName(LnSwapKind.SUBMARINE)}
          subtitleTrailingColor={theme.colors.accentBrand}
        />
      </AquaCard.surface>

      <AquaInfoSheet
        visible={isInfoVisible}
        onClose={closeInfo}
        leading={{ kind: 'icon' }}
        title={t('lightningSwapInfoTitle')}
        intro={t('lightningSwapInfoBody')}
        primaryButtonText={t('commonGotIt')}
        onPrimaryButtonPress={closeInfo}
      />
    </>
  );
};

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  spacer: {
    height: 16,
  },
});
