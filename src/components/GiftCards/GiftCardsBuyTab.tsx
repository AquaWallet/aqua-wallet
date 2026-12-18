/**
 * The grid owns the scroll rather than sitting in one: each tile mounts a remote
 * brand image, so a plain ScrollView would fetch the whole catalog's artwork at
 * once. The shared header rides along as ListHeaderComponent so it still scrolls
 * away with the content.
 */

import React, { useState } from 'react';
import { FlatList, LayoutChangeEvent, StyleSheet, View } from 'react-native';
import { AquaIcon } from '../Icon/AquaIcon';
import { AquaSkeleton } from '../AquaSkeleton/AquaSkeleton';
import { EmptyListState } from '../EmptyListState/EmptyListState';
import { formatGiftCardRange, useTranslation } from '../../services';
import type { GiftCardSummary, GiftCardsBuyState } from '../../services';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme';
import { GiftCard, GIFT_CARD_LOGO_ASPECT_RATIO } from './GiftCard';

const GRID_COLUMNS = 2;
const SKELETON_ROWS = 3;
const COLUMN_GAP = spacing.m1;

/** Roughly two screens of tiles — enough to fill the viewport without prefetching the catalog. */
const INITIAL_ROWS = 4;

interface GiftCardsBuyTabProps {
  state: GiftCardsBuyState;
  onProductPress: (product: GiftCardSummary) => void;
  /** Tab control + search + category chips, scrolling with the grid. */
  header: React.ReactElement;
}

const EMPTY_STATES = {
  needsRegion: {
    Icon: AquaIcon.gift,
    titleKey: 'giftCardsSetRegionTitle',
    subtitleKey: 'giftCardsSetRegionMessage',
  },
  regionEmpty: {
    Icon: AquaIcon.gift,
    titleKey: 'giftCardsRegionEmptyTitle',
    subtitleKey: 'giftCardsRegionEmptyMessage',
  },
  noResults: {
    Icon: AquaIcon.search,
    titleKey: 'giftCardsNoResultsTitle',
    subtitleKey: 'giftCardsNoResultsMessage',
  },
  noFavorites: {
    Icon: AquaIcon.heart,
    titleKey: 'giftCardSavedEmptyTitle',
    subtitleKey: 'giftCardSavedEmptyMessage',
  },
} as const;

export const GiftCardsBuyTab: React.FC<GiftCardsBuyTabProps> = ({
  state,
  onProductPress,
  header,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  // Measured on the list itself, so it is already inset by the container's padding.
  const [gridWidth, setGridWidth] = useState(0);
  const columnWidth =
    gridWidth > 0 ? (gridWidth - COLUMN_GAP * (GRID_COLUMNS - 1)) / GRID_COLUMNS : 0;

  const handleLayout = (event: LayoutChangeEvent) => {
    setGridWidth(event.nativeEvent.layout.width);
  };

  const renderEmpty = (key: keyof typeof EMPTY_STATES) => {
    const { Icon, titleKey, subtitleKey } = EMPTY_STATES[key];
    return (
      <EmptyListState
        icon={<Icon size={32} color={theme.colors.textSecondary} />}
        title={t(titleKey)}
        subtitle={t(subtitleKey)}
      />
    );
  };

  const renderPlaceholder = () => {
    if (columnWidth === 0) {
      return null;
    }
    switch (state.kind) {
      case 'needsRegion':
        return renderEmpty('needsRegion');
      case 'empty':
        return renderEmpty(state.reason);
      case 'loading':
        return (
          <AquaSkeleton.Group gap={spacing.m1}>
            <View style={styles.skeletonGrid}>
              {Array.from({ length: SKELETON_ROWS * GRID_COLUMNS }).map((_, i) => (
                <View key={i} style={{ width: columnWidth }}>
                  <AquaSkeleton.Box
                    width="100%"
                    height={columnWidth / GIFT_CARD_LOGO_ASPECT_RATIO}
                    borderRadius={spacing.s}
                    style={styles.skeletonLogo}
                  />
                  <View style={styles.skeletonText}>
                    <View style={styles.skeletonTitleRow}>
                      <AquaSkeleton.Text width="55%" />
                      <AquaSkeleton.Text width="20%" />
                    </View>
                    <AquaSkeleton.Text width="72%" />
                  </View>
                </View>
              ))}
            </View>
          </AquaSkeleton.Group>
        );
      case 'ready':
        return null;
    }
  };

  return (
    <View style={styles.container}>
      <FlatList
        onLayout={handleLayout}
        data={state.kind === 'ready' ? state.products : []}
        keyExtractor={product => product.id}
        numColumns={GRID_COLUMNS}
        columnWrapperStyle={styles.row}
        contentContainerStyle={styles.content}
        ListHeaderComponent={header}
        ListEmptyComponent={renderPlaceholder() ?? undefined}
        // Tiles are sized from a measurement, so they must re-render when it lands.
        extraData={columnWidth}
        renderItem={({ item }) => (
          <GiftCard
            variant="short"
            product={item}
            priceRange={formatGiftCardRange(item)}
            style={{ width: columnWidth }}
            onPress={() => onProductPress(item)}
          />
        )}
        initialNumToRender={INITIAL_ROWS * GRID_COLUMNS}
        maxToRenderPerBatch={INITIAL_ROWS * GRID_COLUMNS}
        windowSize={5}
        removeClippedSubviews
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: spacing.m1,
  },
  content: {
    paddingVertical: spacing.m1,
  },
  row: {
    gap: COLUMN_GAP,
    marginBottom: COLUMN_GAP,
  },
  skeletonGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.m1,
  },
  skeletonLogo: {
    marginBottom: spacing.s,
  },
  skeletonText: {
    gap: spacing.xs,
  },
  skeletonTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
});
