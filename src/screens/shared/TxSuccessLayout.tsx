import React, { useCallback, useRef, useState } from 'react';
import { View, StyleSheet, StatusBar, Animated, type LayoutChangeEvent } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { AquaText } from '../../components/Text/AquaText';
import { AquaButton } from '../../components/Button/AquaButton';
import {
  AquaLogoIcon,
  CloseIcon,
  AquaContextualGlassIcon,
  AquaAssetIcon,
} from '../../components/Icon';
import { useNavigationBarColor } from '../../hooks';
import { useTranslation, type Asset } from '../../services';
import { AquaPrimitiveColors, withOpacity } from '../../theme/colors';
import { coverY, getSuccessAnimation } from './successAnimation';
import { TxSuccessAnimation } from './TxSuccessAnimation';

const UI_FADE_IN_MS = 600;

export const TX_SUCCESS_DARK_BLUE = AquaPrimitiveColors.palatinateBlue750; // #022173

interface TxSuccessLayoutProps {
  asset: Asset;
  label: string;
  formattedAmount: string;
  onDone: () => void;
  /** Replaces the Got It button; the close icon still calls `onDone`. */
  primaryAction?: { text: string; onPress: () => void };
  /** Rendered above the primary button. */
  ctaAccessory?: React.ReactNode;
  /** Rendered below the primary button. */
  secondaryAction?: React.ReactNode;
}

export const TxSuccessLayout: React.FC<TxSuccessLayoutProps> = ({
  asset,
  label,
  formattedAmount,
  onDone,
  primaryAction,
  ctaAccessory,
  secondaryAction,
}) => {
  const { t } = useTranslation();

  const animation = getSuccessAnimation(asset);
  const hasAnimation = animation !== null;
  const [showUI, setShowUI] = useState(!hasAnimation);
  const uiOpacity = useRef(new Animated.Value(hasAnimation ? 0 : 1)).current;

  const { top: safeAreaTop } = useSafeAreaInsets();
  const [rootSize, setRootSize] = useState<{ width: number; height: number } | null>(null);
  const [mainContentY, setMainContentY] = useState<number | null>(null);

  const handleRootLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setRootSize({ width, height });
  }, []);

  const handleMainContentLayout = useCallback((event: LayoutChangeEvent) => {
    setMainContentY(event.nativeEvent.layout.y);
  }, []);

  const copyOffset =
    animation?.copyTopY !== undefined && rootSize && mainContentY !== null
      ? Math.max(
          0,
          coverY(animation.source, animation.copyTopY, rootSize) - safeAreaTop - mainContentY,
        )
      : null;

  const handleReveal = useCallback(() => {
    setShowUI(true);
    Animated.timing(uiOpacity, {
      toValue: 1,
      duration: UI_FADE_IN_MS,
      useNativeDriver: true,
    }).start();
  }, [uiOpacity]);

  useNavigationBarColor(AquaPrimitiveColors.aquaBlue300, 'dark');

  const renderCopy = () => (
    <>
      <AquaText.body1Medium
        text={label}
        style={{ color: withOpacity(TX_SUCCESS_DARK_BLUE, 0.8) }}
      />
      <View style={styles.gap8} />
      <AquaText.h3SemiBold text={formattedAmount} style={{ color: TX_SUCCESS_DARK_BLUE }} />
    </>
  );

  return (
    <View style={styles.root} onLayout={handleRootLayout}>
      <StatusBar barStyle="dark-content" />

      {animation && <TxSuccessAnimation animation={animation} onReveal={handleReveal} />}

      <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
        <Animated.View
          style={[styles.fill, { opacity: uiOpacity }]}
          pointerEvents={showUI ? 'auto' : 'none'}
        >
          <View style={styles.header}>
            <View style={styles.headerSpacer} />
            <AquaContextualGlassIcon
              icon={<CloseIcon color={AquaPrimitiveColors.aquaBlue500} size={24} />}
              onPress={onDone}
            />
          </View>

          <View
            style={[
              styles.mainContent,
              hasAnimation &&
                (copyOffset !== null ? styles.mainContentAnchored : styles.mainContentAnimated),
            ]}
            onLayout={handleMainContentLayout}
          >
            {hasAnimation ? (
              <>
                {copyOffset !== null && (
                  // Shrinks before the copy does, so a short screen keeps the copy above the CTAs.
                  <View style={[styles.copyAnchorSpacer, { height: copyOffset }]} />
                )}
                <View
                  style={[styles.animatedCopy, copyOffset !== null && styles.animatedCopyAnchored]}
                >
                  {renderCopy()}
                </View>
              </>
            ) : (
              <View style={styles.messageModule}>
                <AquaLogoIcon color={TX_SUCCESS_DARK_BLUE} size={220} />
                <View style={styles.gap24} />
                <View style={styles.assetIconContainer}>
                  {/* Unreachable today: getSuccessAnimation covers every asset. Kept so a
                      future asset without an animation still gets something. */}
                  {!asset.isUnknown() && <AquaAssetIcon asset={asset} size={240} />}
                </View>
                <View style={styles.gap24} />
                <View style={styles.copySection}>{renderCopy()}</View>
              </View>
            )}
          </View>

          <View style={styles.ctaModule}>
            {ctaAccessory}

            <AquaButton.primary
              text={primaryAction?.text ?? t('commonGotIt')}
              onPress={primaryAction?.onPress ?? onDone}
              backgroundColor={AquaPrimitiveColors.white}
              textColor={TX_SUCCESS_DARK_BLUE}
            />

            {secondaryAction && (
              <>
                <View style={styles.gap16} />
                {secondaryAction}
              </>
            )}
          </View>
        </Animated.View>
      </SafeAreaView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: AquaPrimitiveColors.aquaBlue300,
  },
  container: {
    flex: 1,
  },
  fill: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  headerSpacer: {
    flex: 1,
  },
  mainContent: {
    flex: 1,
    paddingHorizontal: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  mainContentAnimated: {
    justifyContent: 'flex-end',
  },
  mainContentAnchored: {
    justifyContent: 'flex-start',
  },
  copyAnchorSpacer: {
    flexShrink: 1,
  },
  animatedCopy: {
    alignItems: 'center',
    width: '100%',
    marginBottom: 32,
  },
  animatedCopyAnchored: {
    marginBottom: 0,
  },
  messageModule: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 64,
  },
  assetIconContainer: {
    width: 240,
    height: 240,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copySection: {
    alignItems: 'center',
    width: '100%',
  },
  ctaModule: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 32,
  },
  gap8: {
    height: 8,
  },
  gap16: {
    height: 16,
  },
  gap24: {
    height: 24,
  },
});
