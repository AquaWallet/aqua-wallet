import React from 'react';
import { StyleSheet, View } from 'react-native';
import { AquaText } from '../Text/AquaText';
import { AquaLinearProgressIndicator } from '../Progress/Progress';
import { useAquaTheme } from '../../theme/theme';
import { useUtils } from '../../services';
import { spacing } from '../../theme/spacing';

export interface AquaCountdownProps {
  /** Absolute server deadline. Null leaves the timer unresolved. */
  deadline: number | null;
  startedAt: number | null;
  now: number;
  message: string;
  showProgress?: boolean;
  pendingText?: string;
}

/** Display only: reaching zero never completes or cancels an order. */
export const AquaCountdown: React.FC<AquaCountdownProps> = ({
  deadline,
  startedAt,
  now,
  message,
  showProgress = true,
  pendingText,
}) => {
  const { theme } = useAquaTheme();
  const { date } = useUtils();
  const resolved = deadline !== null && Number.isFinite(deadline);
  const duration = resolved && startedAt !== null ? deadline - startedAt : 0;
  const progress = !resolved
    ? undefined
    : duration > 0
    ? Math.max(0, Math.min(1, (deadline - now) / duration))
    : 0;
  const text = resolved
    ? date.countdown(Math.ceil(Math.max(0, deadline - now) / 1000), { zeroAsCountdown: true })
    : pendingText ?? '--:--';
  return (
    <View style={[styles.container, { backgroundColor: theme.colors.surfacePrimary }]}>
      <AquaText.h2SemiBold text={text} accessibilityLabel={text} />
      <AquaText.body2Medium text={message} textAlign="center" color={theme.colors.textSecondary} />
      {showProgress && (
        <AquaLinearProgressIndicator
          progress={progress}
          backgroundColor={theme.colors.surfaceBorderSecondary}
          style={styles.progress}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { borderRadius: spacing.s, padding: spacing.m1, gap: spacing.s, alignItems: 'center' },
  progress: { width: '100%' },
});
