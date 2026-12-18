import React from 'react';
import { View, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { AquaRingedIcon, type RingedIconVariant } from '../Icon/AquaRingedIcon';
import { AquaButton } from '../Button/AquaButton';
import { AquaText } from '../Text/AquaText';
import { useAquaTheme } from '../../theme/theme';
import { AquaParagraphLineHeight } from '../../theme/typography';
import { spacing } from '../../theme/spacing';

interface EmptyListStateProps {
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  paragraphSubtitle?: boolean;
  iconVariant?: RingedIconVariant;
  ringedIcon?: boolean;
  paddingTop?: number;
  action?: { text: string; onPress: () => void };
  style?: StyleProp<ViewStyle>;
}

export const EmptyListState: React.FC<EmptyListStateProps> = ({
  icon,
  title,
  subtitle,
  paragraphSubtitle,
  iconVariant,
  ringedIcon = true,
  paddingTop = 86,
  action,
  style,
}) => {
  const { theme } = useAquaTheme();
  return (
    <View
      style={[
        styles.container,
        // The button would otherwise sit on the bottom edge of a card that hosts the state.
        { paddingTop, paddingBottom: action ? spacing.m3 : undefined },
        style,
      ]}
    >
      {ringedIcon ? <AquaRingedIcon icon={icon} variant={iconVariant} /> : icon}
      <View style={styles.textContainer}>
        <AquaText.h4Medium
          text={title}
          style={{ color: theme.colors.textPrimary, textAlign: 'center' }}
        />
        {subtitle !== undefined && (
          <AquaText.body1
            text={subtitle}
            height={paragraphSubtitle ? AquaParagraphLineHeight.body1 : undefined}
            style={{ color: theme.colors.textSecondary, textAlign: 'center' }}
          />
        )}
      </View>
      {action && <AquaButton.secondary text={action.text} onPress={action.onPress} />}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    paddingHorizontal: 32,
    gap: 24,
  },
  textContainer: {
    gap: 8,
    alignItems: 'center',
  },
});
