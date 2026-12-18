import React from 'react';
import { View, StyleSheet } from 'react-native';
import { AquaText } from '../Text/AquaText';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';
import { FORCE_LTR_TEXT_STYLE, FORCE_LTR_VIEW_STYLE, forceLTRText } from '../../theme/rtl';

export interface SeedListItemProps {
  index: number; // 1-12 (display number)
  word: string;
  isFirst?: boolean;
  isLast?: boolean;
}

// The list card's rounded corners eat into the outer rows, so they get extra padding on that edge.
export const SEED_LIST_EDGE_ROW_PADDING = spacing.s + spacing.xs;

export const SeedListItem: React.FC<SeedListItemProps> = ({ index, word, isFirst, isLast }) => {
  const { theme } = useAquaTheme();

  return (
    <View
      style={[
        styles.container,
        isFirst && styles.firstRow,
        isLast && styles.lastRow,
        FORCE_LTR_VIEW_STYLE,
      ]}
    >
      <View style={styles.indexContainer}>
        <AquaText.body2Medium
          text={forceLTRText(String(index))}
          style={{ ...styles.indexText, ...FORCE_LTR_TEXT_STYLE }}
          color={theme.colors.textTertiary}
          maxLines={1}
        />
      </View>

      <AquaText.body1Medium text={word} style={FORCE_LTR_TEXT_STYLE} />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 16,
  },
  firstRow: {
    paddingTop: SEED_LIST_EDGE_ROW_PADDING,
  },
  lastRow: {
    paddingBottom: SEED_LIST_EDGE_ROW_PADDING,
  },
  indexContainer: {
    minWidth: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  indexText: {
    textAlign: 'center',
  },
});
