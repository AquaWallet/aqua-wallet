import React, {
  forwardRef,
  ReactNode,
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Animated,
  Pressable,
  StyleProp,
  StyleSheet,
  TextLayoutEvent,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import ViewShot, { captureRef, type ViewShotRef } from 'react-native-view-shot';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';
import { useAquaTheme } from '../../theme/theme';
import { AquaAddressTypography } from '../../theme/typography';
import { withOpacity } from '../../theme/colors';
import { spacing } from '../../theme/spacing';
import { AquaIcon } from '../Icon/AquaIcon';
import { AquaText } from '../Text/AquaText';
import { AquaCard } from '../Card/AquaCard';
import {
  AquaColoredText,
  ColoredTextType,
  type AquaColoredTextProps,
} from '../ColoredText/AquaColoredText';
import { AquaQrCode } from './AquaQrCode';
import { AquaSkeleton } from '../AquaSkeleton/AquaSkeleton';
import { AssetId, useTranslation } from '../../services';
import { logger } from '../../utils/logger';

const LOG_TAG = 'AquaQrCard';

const DEFAULT_QR_SIZE = 220;
const DEFAULT_LOGO_SIZE = 48;

const HAPTIC_OPTIONS = {
  enableVibrateFallback: true,
  ignoreAndroidSystemSettings: false,
};

export interface AquaQrCardProps {
  /** Data encoded in the QR (BIP21 URI, Lightning invoice, xpub, etc.) */
  value: string;
  displayText?: string;
  assetId?: AssetId;
  /** When omitted, the card is non-interactive. */
  onPress?: () => void;
  /**
   * While true, the QR keeps rendering the last valid value (no flicker)
   * and, if no valid value has ever been shown, renders `loadingText`
   * instead of the address.
   */
  isLoading?: boolean;
  /** Loading message shown when there is no valid value yet. */
  loadingText?: string;
  /** Forwarded to `AquaColoredText.truncate`. Enables middle-ellipsis truncation. */
  truncate?: boolean;
  truncateLength?: number;
  shouldWrap?: boolean;
  textAlign?: AquaColoredTextProps['textAlign'];
  chip?: ReactNode;
  headerContent?: ReactNode;
  footerContent?: ReactNode;
  addressTrailing?: ReactNode;
  size?: number;
  logoSize?: number;
  style?: ViewStyle;
  textStyle?: StyleProp<TextStyle>;
  /** Android line breaking. */
  textBreakStrategy?: AquaColoredTextProps['textBreakStrategy'];
  /** When true, suppresses the address/loading text below the QR. */
  hideText?: boolean;
  /** Clamps a longer caption to this many lines behind a "Show full address" link. */
  collapsedLines?: number;
}

export interface AquaQrCardRef {
  /** Capture the QR area as a base64 PNG (no data-URI prefix). */
  capture: () => Promise<string | null>;
}

export const AquaQrCard = forwardRef<AquaQrCardRef, AquaQrCardProps>(
  (
    {
      value,
      displayText,
      assetId,
      onPress,
      isLoading = false,
      loadingText,
      truncate = false,
      truncateLength,
      shouldWrap = false,
      textAlign = 'center',
      chip,
      headerContent,
      footerContent,
      addressTrailing,
      size = DEFAULT_QR_SIZE,
      logoSize = DEFAULT_LOGO_SIZE,
      style,
      textStyle,
      textBreakStrategy = 'simple',
      hideText = false,
      collapsedLines,
    },
    ref,
  ) => {
    const { theme } = useAquaTheme();
    const { t } = useTranslation();
    const scaleAnim = useRef(new Animated.Value(1)).current;
    const viewShotRef = useRef<ViewShotRef>(null);
    const hasValidValue = useRef(false);
    const lastValidValue = useRef<string>('');
    const lastValidDisplay = useRef<string>('');
    const [measured, setMeasured] = useState<{
      text: string;
      lineCount: number;
      lastLineHeight: number;
    } | null>(null);
    const [expandedText, setExpandedText] = useState<string | null>(null);

    useImperativeHandle(
      ref,
      () => ({
        capture: async () => {
          if (!viewShotRef.current) return null;
          try {
            return await captureRef(viewShotRef, {
              format: 'png',
              quality: 1,
              result: 'base64',
            });
          } catch (error) {
            logger.error(LOG_TAG, 'Failed to capture QR', error);
            return null;
          }
        },
      }),
      [],
    );

    const handlePressIn = useCallback(() => {
      ReactNativeHapticFeedback.trigger('impactLight', HAPTIC_OPTIONS);
      Animated.spring(scaleAnim, {
        toValue: 0.97,
        useNativeDriver: true,
      }).start();
    }, [scaleAnim]);

    const handlePressOut = useCallback(() => {
      Animated.spring(scaleAnim, {
        toValue: 1,
        friction: 3,
        tension: 40,
        useNativeDriver: true,
      }).start();
    }, [scaleAnim]);

    const { qrValue, displayValue, hasContent } = useMemo(() => {
      if (value && !isLoading) {
        const nextDisplay = displayText ?? value;
        hasValidValue.current = true;
        lastValidValue.current = value;
        lastValidDisplay.current = nextDisplay;
        return { qrValue: value, displayValue: nextDisplay, hasContent: true };
      }
      if (hasValidValue.current) {
        return {
          qrValue: lastValidValue.current,
          displayValue: lastValidDisplay.current,
          hasContent: true,
        };
      }
      return { qrValue: '', displayValue: '', hasContent: false };
    }, [value, isLoading, displayText]);

    const showAddress = hasContent && !hideText;
    const isCollapsed =
      collapsedLines !== undefined &&
      measured?.text === displayValue &&
      measured.lineCount > collapsedLines &&
      expandedText !== displayValue;

    // Measured on an unclamped hidden copy: a clamped Text only reports the lines it shows.
    const handleMeasureLayout = (event: TextLayoutEvent) => {
      const { lines } = event.nativeEvent;
      const lastShownLine = lines[Math.min(collapsedLines ?? lines.length, lines.length) - 1];
      const next = {
        text: displayValue,
        lineCount: lines.length,
        lastLineHeight: lastShownLine?.height ?? 0,
      };
      setMeasured(previous =>
        previous?.text === next.text &&
        previous.lineCount === next.lineCount &&
        previous.lastLineHeight === next.lastLineHeight
          ? previous
          : next,
      );
    };
    const showLoading = !hasContent && isLoading && !hideText;
    const isDisabled = !value || isLoading || !onPress;

    // flatten() may return null for an all-falsy input; the card and text props take undefined.
    const cardStyle = StyleSheet.flatten([styles.card, style]) ?? undefined;
    const addressStyle =
      StyleSheet.flatten([
        AquaAddressTypography.body2,
        { color: theme.colors.textPrimary },
        textStyle,
        addressTrailing ? styles.addressShrink : null,
      ]) ?? undefined;

    const card = (
      <Animated.View style={{ transform: [{ scale: scaleAnim }] }}>
        <AquaCard.surface style={cardStyle}>
          {chip ? <View style={styles.chip}>{chip}</View> : null}
          {headerContent ? <View style={styles.header}>{headerContent}</View> : null}

          <ViewShot ref={viewShotRef} options={{ format: 'png', quality: 1 }}>
            {hasContent ? (
              <AquaQrCode value={qrValue} assetId={assetId} size={size} logoSize={logoSize} />
            ) : (
              <AquaSkeleton.Box width={size} height={size} borderRadius={6} />
            )}
          </ViewShot>

          {showAddress && (
            <View
              style={[
                styles.addressContainer,
                textAlign !== 'center' && styles.addressContainerStretch,
                addressTrailing ? styles.addressRow : null,
              ]}
            >
              <View style={collapsedLines !== undefined ? styles.collapsibleText : null}>
                <AquaColoredText
                  text={displayValue}
                  colorType={ColoredTextType.COLORED_INTEGERS}
                  style={addressStyle}
                  textAlign={textAlign}
                  maxLines={isCollapsed ? collapsedLines : undefined}
                  ellipsizeMode={isCollapsed ? 'clip' : undefined}
                  shouldWrap={shouldWrap}
                  truncate={truncate}
                  truncateLength={truncateLength}
                  textBreakStrategy={textBreakStrategy}
                />
                {isCollapsed && (
                  <LinearGradient
                    pointerEvents="none"
                    colors={[
                      withOpacity(theme.colors.surfacePrimary, 0),
                      theme.colors.surfacePrimary,
                    ]}
                    style={[styles.lastLineFade, { height: measured.lastLineHeight }]}
                  />
                )}
                {collapsedLines !== undefined && (
                  <View
                    pointerEvents="none"
                    style={styles.measureCopy}
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                  >
                    <AquaColoredText
                      text={displayValue}
                      colorType={ColoredTextType.COLORED_INTEGERS}
                      style={addressStyle}
                      textAlign={textAlign}
                      textBreakStrategy={textBreakStrategy}
                      onTextLayout={handleMeasureLayout}
                    />
                  </View>
                )}
              </View>
              {addressTrailing}
            </View>
          )}

          {showAddress && isCollapsed && (
            <Pressable
              onPress={() => setExpandedText(displayValue)}
              hitSlop={spacing.s}
              style={styles.showFullAddress}
              accessibilityRole="button"
            >
              <AquaText.body2
                text={t('qrCardShowFullAddress')}
                style={{ color: theme.colors.accentBrand }}
              />
              <AquaIcon.chevronDown color={theme.colors.accentBrand} size={16} />
            </Pressable>
          )}

          {showLoading && (
            <View style={styles.addressContainer}>
              <AquaText.body2
                text={loadingText ?? t('qrCardGeneratingAddress')}
                style={{ color: theme.colors.textSecondary }}
              />
            </View>
          )}

          {footerContent ? <View style={styles.footer}>{footerContent}</View> : null}
        </AquaCard.surface>
      </Animated.View>
    );

    if (!onPress) {
      return card;
    }

    return (
      <Pressable
        onPress={onPress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        disabled={isDisabled}
      >
        {card}
      </Pressable>
    );
  },
);

AquaQrCard.displayName = 'AquaQrCard';

const styles = StyleSheet.create({
  card: {
    padding: 24,
    alignItems: 'center',
    gap: 16,
  },
  chip: {
    alignSelf: 'center',
  },
  header: {
    alignItems: 'center',
  },
  addressContainer: {
    alignItems: 'center',
    width: '100%',
    paddingHorizontal: 8,
  },
  addressContainerStretch: {
    alignItems: 'stretch',
  },
  addressRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
  },
  addressShrink: {
    flexShrink: 1,
  },
  collapsibleText: {
    alignSelf: 'stretch',
  },
  lastLineFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  measureCopy: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    opacity: 0,
  },
  showFullAddress: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  footer: {
    alignSelf: 'center',
  },
});
