import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { AquaText } from '../../components/Text/AquaText';
import { AquaTopAppBar } from '../../components/AppBar/AquaTopAppBar';
import { useTranslation } from '../../services';

export const CardPlaceholderTab: React.FC = () => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();

  return (
    <>
      <AquaTopAppBar title={t('cardTabTitle')} showBackButton={false} />
      <View style={styles.content}>
        <AquaText.body1
          text={t('cardTabSpendWithCard')}
          style={{ color: theme.colors.textSecondary }}
        />
      </View>
    </>
  );
};

const styles = StyleSheet.create({
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
});
