import React from 'react';
import { StyleSheet, View } from 'react-native';
import { getLnProviderName, LnSwapKind, useTranslation } from '../../services';
import { useAquaTheme } from '../../theme/theme';
import { AquaCard } from '../Card/AquaCard';
import { AquaIcon } from '../Icon';
import { AquaListItem } from '../ListItem/AquaListItem';
import { AquaText } from '../Text/AquaText';

export const LightningSwapDetailsSection: React.FC = () => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();

  return (
    <>
      <View style={styles.header}>
        <AquaText.body1SemiBold text={t('lightningSwapDetails')} />
        {AquaIcon.infoCircle({ size: 20, color: theme.colors.textPrimary })}
      </View>

      <View style={styles.spacer} />

      <AquaCard.surface borderRadius={8} elevation={0}>
        <AquaListItem
          title={t('provider')}
          subtitleTrailing={getLnProviderName(LnSwapKind.SUBMARINE)}
          subtitleTrailingColor={theme.colors.accentBrand}
        />
      </AquaCard.surface>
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
