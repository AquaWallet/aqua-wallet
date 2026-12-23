import React, { useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ViewStyle,
} from 'react-native';
import { Asset } from '../../services';
import { spacing } from '../../theme/spacing';
import {
  EmptyBalanceCtaCard,
  getCtaCardChromeHeight,
  getMaxCopyHeightEstimate,
} from './EmptyBalanceCtaCard';
import { CarouselDots } from './CarouselDots';
import { CTA_ARTWORK_HEIGHT, CTA_ARTWORK_MIN_HEIGHT } from './artwork/CtaArtworkFrame';
import {
  getEmptyBalanceCtas,
  isCtaVisible,
  type CtaActionType,
  type CtaVisibilityConditions,
} from './ctaConfig';

const DOT_HEIGHT = 6;
const DOTS_BLOCK_HEIGHT = spacing.m2 + DOT_HEIGHT;
const PAGE_GAP = spacing.m1;
const PAGE_INSET = spacing.m1;

const NO_CONDITIONS: CtaVisibilityConditions = {
  isLnAddressEnabled: false,
  hasNativeBuysProvider: false,
};

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

interface EmptyBalanceCtaCarouselProps {
  asset: Asset;
  onAction: (action: CtaActionType) => void;
  conditions?: CtaVisibilityConditions;
  style?: ViewStyle;
}

export const EmptyBalanceCtaCarousel: React.FC<EmptyBalanceCtaCarouselProps> = ({
  asset,
  onAction,
  conditions = NO_CONDITIONS,
  style,
}) => {
  const cards =
    getEmptyBalanceCtas(asset)?.filter(config => isCtaVisible(config, conditions)) ?? null;

  const [pageWidth, setPageWidth] = useState(0);
  const [availableHeight, setAvailableHeight] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);
  const [copyHeight, setCopyHeight] = useState(getMaxCopyHeightEstimate);
  const [activeIndex, setActiveIndex] = useState(0);

  const handleLayout = (e: LayoutChangeEvent) => {
    const { height } = e.nativeEvent.layout;
    if (height > 0 && height !== availableHeight) {
      setAvailableHeight(height);
    }
  };

  // Measure the paging viewport directly so page width matches the snap area.
  const handleViewportLayout = (e: LayoutChangeEvent) => {
    const width = e.nativeEvent.layout.width - 2 * PAGE_INSET;
    if (width > 0 && width !== pageWidth) {
      setPageWidth(width);
    }
  };

  const handleContentSizeChange = (_w: number, h: number) => {
    if (h > 0 && h !== contentHeight) {
      setContentHeight(h);
    }
  };

  const handleCopyHeightChange = (height: number) => {
    setCopyHeight(prev => Math.max(prev, height));
  };

  const pageStride = pageWidth + PAGE_GAP;

  const handleMomentumEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (pageWidth > 0) {
      setActiveIndex(Math.round(e.nativeEvent.contentOffset.x / pageStride));
    }
  };

  if (!cards || cards.length === 0) {
    return null;
  }

  const hasDots = cards.length > 1;
  const chrome = getCtaCardChromeHeight(copyHeight) + (hasDots ? DOTS_BLOCK_HEIGHT : 0);
  const artworkHeight =
    availableHeight > 0
      ? clamp(availableHeight - chrome, CTA_ARTWORK_MIN_HEIGHT, CTA_ARTWORK_HEIGHT)
      : CTA_ARTWORK_HEIGHT;

  const overflows = availableHeight > 0 && contentHeight > availableHeight;

  return (
    <View style={[styles.container, style]} onLayout={handleLayout}>
      <ScrollView
        style={styles.verticalScroll}
        scrollEnabled={overflows}
        onContentSizeChange={handleContentSizeChange}
        showsVerticalScrollIndicator={false}
      >
        <ScrollView
          horizontal
          snapToInterval={pageStride}
          decelerationRate="fast"
          disableIntervalMomentum
          contentContainerStyle={styles.pages}
          showsHorizontalScrollIndicator={false}
          onLayout={handleViewportLayout}
          onMomentumScrollEnd={handleMomentumEnd}
          scrollEventThrottle={16}
        >
          {pageWidth > 0 &&
            cards.map((config, index) => (
              <View key={config.id} style={{ width: pageWidth }}>
                <EmptyBalanceCtaCard
                  config={config}
                  isActive={index === activeIndex}
                  onPress={() => onAction(config.action)}
                  artworkHeight={artworkHeight}
                  copyMinHeight={copyHeight}
                  onCopyHeightChange={handleCopyHeightChange}
                />
              </View>
            ))}
        </ScrollView>

        {hasDots && (
          <View style={styles.dots}>
            <CarouselDots count={cards.length} activeIndex={activeIndex} />
          </View>
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
  },
  verticalScroll: {
    flex: 1,
  },
  pages: {
    gap: PAGE_GAP,
    paddingHorizontal: PAGE_INSET,
  },
  dots: {
    marginTop: spacing.m2,
  },
});
