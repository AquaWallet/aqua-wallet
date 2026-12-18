import React from 'react';
import { View, StyleSheet } from 'react-native';
import { AquaText } from '../../../../components/Text/AquaText';
import { AquaCard } from '../../../../components/Card';
import { useAquaTheme } from '../../../../theme/theme';
import { viewStyles } from './viewStyles';

interface Props {
  foregroundCount: number;
}

export const EventsView: React.FC<Props> = ({ foregroundCount }) => {
  const { theme } = useAquaTheme();

  return (
    <AquaCard.surface>
      <View style={styles.container}>
        <AquaText.subtitle
          text="Events"
          style={{ color: theme.colors.textSecondary, marginBottom: 8 }}
        />
        <View style={styles.row}>
          <AquaText.body2
            text="App Foreground Events"
            style={{ color: theme.colors.textSecondary }}
          />
          <AquaText.body2
            text={String(foregroundCount)}
            style={{ color: theme.colors.textPrimary }}
          />
        </View>
        <AquaText.caption1
          text="Increments each time the app returns from background."
          style={{ color: theme.colors.textSecondary, marginTop: 4 }}
        />
      </View>
    </AquaCard.surface>
  );
};

const styles = StyleSheet.create({
  container: { padding: 16 },
  row: viewStyles.row,
});
