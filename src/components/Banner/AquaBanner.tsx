import React from 'react';
import { View, TouchableOpacity, StyleSheet, ViewStyle } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { useTranslation } from '../../services';
import { AquaCard } from '../Card/AquaCard';
import { AquaText } from '../Text/AquaText';
import { AquaLink } from '../Link/AquaLink';
import { AquaIcon } from '../Icon/AquaIcon';

export interface AquaBannerProps {
  title: string;
  /** Supporting line under the title. Omit for a single-line banner. */
  message?: string;
  variant?: 'warning' | 'info';
  onClose?: () => void;
  /** Inline underlined action link (e.g. "Learn More"). Rendered only when both are set. */
  actionText?: string;
  onActionPress?: () => void;
  style?: ViewStyle;
}

export const AquaBanner: React.FC<AquaBannerProps> = ({
  title,
  message,
  variant = 'warning',
  onClose,
  actionText,
  onActionPress,
  style,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();

  const accentColor = variant === 'warning' ? theme.colors.accentWarning : theme.colors.accentBrand;
  const tintColor =
    variant === 'warning'
      ? theme.colors.accentWarningTransparent
      : theme.colors.accentBrandTransparent;

  const LeadingIcon = variant === 'warning' ? AquaIcon.warning : AquaIcon.infoCircle;

  return (
    <AquaCard.surface color={tintColor} style={style}>
      <View style={styles.row}>
        <LeadingIcon color={accentColor} size={20} />

        <View style={styles.textColumn}>
          <AquaText.subtitle text={title} />
          {message && <AquaText.body2 text={message} color={theme.colors.textSecondary} />}
          {actionText && onActionPress ? (
            <AquaLink text={actionText} onPress={onActionPress} style={styles.actionLink} />
          ) : null}
        </View>

        {onClose && (
          <TouchableOpacity
            onPress={onClose}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={t('close')}
          >
            <AquaIcon.close color={theme.colors.textSecondary} size={20} />
          </TouchableOpacity>
        )}
      </View>
    </AquaCard.surface>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 16,
    gap: 12,
  },
  textColumn: {
    flex: 1,
    gap: 4,
  },
  actionLink: {
    alignSelf: 'flex-start',
  },
});
