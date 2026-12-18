import React from 'react';
import { ScrollView, StyleSheet, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAquaTheme } from '../../theme/theme';
import { AquaParagraphLineHeight } from '../../theme/typography';
import { spacing } from '../../theme/spacing';
import { getBottomSheetKeyboardLayout } from '../BottomSheet/bottomSheetKeyboardLayout';
import { SheetShell } from '../SheetShell/SheetShell';
import { AquaButton } from '../Button/AquaButton';
import { AquaIcon } from '../Icon/AquaIcon';
import { AquaAssetIcon } from '../Icon/AquaAssetIcon';
import { AquaText } from '../Text/AquaText';
import { useTranslation } from '../../services';
import type { Asset } from '../../services/wallet/types';

const LEADING_SIZE = 24;
// Figma's 650 minus its 13dp home-indicator strip, which the safe-area inset replaces.
const MAX_HEIGHT_ABOVE_HOME_INDICATOR = 637;

export type AquaInfoSheetLeading =
  | { kind: 'icon'; icon?: React.ReactNode }
  | { kind: 'asset'; asset: Asset };

export interface AquaInfoSheetSection {
  title: string;
  body: string;
}

export interface AquaInfoSheetProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  leading?: AquaInfoSheetLeading;
  intro: string;
  sections?:
    | readonly [AquaInfoSheetSection]
    | readonly [AquaInfoSheetSection, AquaInfoSheetSection]
    | readonly [AquaInfoSheetSection, AquaInfoSheetSection, AquaInfoSheetSection];
  primaryButtonText: string;
  onPrimaryButtonPress: () => void;
  secondaryButtonText?: string;
  onSecondaryButtonPress?: () => void;
}

export const AquaInfoSheet: React.FC<AquaInfoSheetProps> = ({
  visible,
  onClose,
  title,
  leading,
  intro,
  sections,
  primaryButtonText,
  onPrimaryButtonPress,
  secondaryButtonText,
  onSecondaryButtonPress,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const { maxHeight: screenMaxHeight } = getBottomSheetKeyboardLayout({
    viewportHeight: windowHeight,
    keyboardHeight: 0,
    avoidance: 'shift',
    topInset: insets.top,
  });

  const renderLeading = () => {
    if (!leading) return null;
    if (leading.kind === 'asset') {
      return <AquaAssetIcon asset={leading.asset} size={LEADING_SIZE} />;
    }
    return (
      leading.icon ?? <AquaIcon.question size={LEADING_SIZE} color={theme.colors.textPrimary} />
    );
  };

  return (
    <SheetShell
      visible={visible}
      onClose={onClose}
      claimTouchStart
      style={[
        styles.sheet,
        {
          backgroundColor: theme.colors.surfacePrimary,
          maxHeight: Math.min(MAX_HEIGHT_ABOVE_HOME_INDICATOR + insets.bottom, screenMaxHeight),
        },
      ]}
    >
      {panHandlers => (
        <>
          <View style={styles.content} {...panHandlers}>
            <View style={styles.grabberContainer}>
              <View style={[styles.grabber, { backgroundColor: theme.colors.sheetGrabber }]} />
            </View>

            <View style={styles.header}>
              {renderLeading()}
              <View style={styles.title}>
                <AquaText.subtitleSemiBold text={title} color={theme.colors.textPrimary} />
              </View>
              <TouchableOpacity
                onPress={onClose}
                hitSlop={spacing.s}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={t('close')}
              >
                <AquaIcon.close size={LEADING_SIZE} color={theme.colors.textPrimary} />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.scrollArea}
              showsVerticalScrollIndicator={false}
              bounces={false}
              overScrollMode="never"
            >
              {/* Claims touches here so the sheet's drag view can't block scrolling on Android. */}
              <View style={styles.scrollContent} onStartShouldSetResponder={() => true}>
                <AquaText.body1
                  text={intro}
                  color={theme.colors.textSecondary}
                  style={styles.paragraph}
                />
                {sections?.map(section => (
                  <View key={section.title} style={styles.section}>
                    <AquaText.body1SemiBold text={section.title} color={theme.colors.textPrimary} />
                    <AquaText.body1
                      text={section.body}
                      color={theme.colors.textSecondary}
                      style={styles.paragraph}
                    />
                  </View>
                ))}
              </View>
            </ScrollView>
          </View>

          <View style={[styles.buttons, { paddingBottom: insets.bottom + spacing.m3 }]}>
            <AquaButton.primary text={primaryButtonText} onPress={onPrimaryButtonPress} />
            {secondaryButtonText && onSecondaryButtonPress ? (
              <AquaButton.secondary text={secondaryButtonText} onPress={onSecondaryButtonPress} />
            ) : null}
          </View>
        </>
      )}
    </SheetShell>
  );
};

const styles = StyleSheet.create({
  sheet: {
    bottom: 0,
    left: 0,
    right: 0,
  },
  content: {
    flexShrink: 1,
  },
  grabberContainer: {
    height: 13,
    marginBottom: 16,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  grabber: {
    width: 48,
    height: 5,
    borderRadius: 100,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.m1,
    marginHorizontal: spacing.m1,
    padding: spacing.m1,
  },
  title: {
    flex: 1,
  },
  scrollArea: {
    flexShrink: 1,
  },
  scrollContent: {
    gap: spacing.m2,
    paddingHorizontal: spacing.m3,
    paddingTop: spacing.s,
    paddingBottom: spacing.m2,
  },
  paragraph: {
    lineHeight: AquaParagraphLineHeight.body1,
  },
  section: {
    gap: spacing.s,
  },
  buttons: {
    flexShrink: 0,
    gap: spacing.m1,
    paddingHorizontal: spacing.m3,
  },
});
