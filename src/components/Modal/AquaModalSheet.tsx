import React, { useState } from 'react';
import { StyleSheet, TouchableOpacity, View, ViewStyle } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AquaText, AquaButton, AquaRingedIcon } from '../';
import { AquaIcon } from '../Icon/AquaIcon';
import { useAquaTheme } from '../../theme/theme';
import { AquaParagraphLineHeight } from '../../theme/typography';
import { spacing } from '../../theme/spacing';
import { useAquaToast } from '../Toast/AquaToastProvider';
import { SheetShell } from '../SheetShell/SheetShell';
import { useTranslation } from '../../services';
import type { RingedIconVariant, AquaButtonVariant } from '../';

export interface AquaModalSheetProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  message: string;
  messageTertiary?: string;
  /** Renders in a collapsible card with a copy button */
  expandableDetails?: string;
  primaryButtonText: string;
  onPrimaryButtonPress: () => void;
  primaryButtonVariant?: AquaButtonVariant;
  secondaryButtonText?: string;
  onSecondaryButtonPress?: () => void;
  icon?: React.ReactNode;
  illustration?: React.ReactNode;
  iconVariant?: RingedIconVariant;
  isDismissible?: boolean;
  /** Spins the primary button, disables both buttons and blocks dismissal */
  isLoading?: boolean;
  /**
   * Runs once the close animation has finished and the sheet is gone. Navigate from here, not from
   * a button handler: a screen pushed while the sheet still closes can freeze mid-transition on Android.
   */
  onHidden?: () => void;
  style?: ViewStyle;
}

export const AquaModalSheet: React.FC<AquaModalSheetProps> = ({
  visible,
  onClose,
  title,
  message,
  messageTertiary,
  expandableDetails,
  primaryButtonText,
  onPrimaryButtonPress,
  primaryButtonVariant = 'normal',
  secondaryButtonText,
  onSecondaryButtonPress,
  icon,
  illustration,
  iconVariant = 'normal',
  isDismissible = true,
  isLoading = false,
  onHidden,
  style,
}) => {
  const { theme } = useAquaTheme();
  const { showToast } = useAquaToast();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [isDetailsExpanded, setIsDetailsExpanded] = useState(false);

  const handleCopyDetails = () => {
    if (expandableDetails) {
      Clipboard.setString(expandableDetails);
      showToast(t('copiedToClipboard'));
    }
  };

  return (
    <SheetShell
      visible={visible}
      onClose={onClose}
      dismissible={isDismissible && !isLoading}
      claimTouchStart
      // The sheet stays mounted between openings, so each one starts collapsed again.
      onOpen={() => setIsDetailsExpanded(false)}
      onHidden={onHidden}
      style={[
        styles.bottomSheet,
        { bottom: insets.bottom + 20, backgroundColor: theme.colors.surfacePrimary },
        style,
      ]}
    >
      {panHandlers => (
        <View style={styles.sheetContent} {...panHandlers}>
          <View style={styles.content}>
            {icon && (
              <View style={styles.iconContainer}>
                <AquaRingedIcon icon={icon} variant={iconVariant} />
              </View>
            )}

            {illustration && <View style={styles.illustrationContainer}>{illustration}</View>}

            <AquaText.h4Medium
              text={title}
              color={theme.colors.textPrimary}
              textAlign="center"
              style={styles.title}
            />

            <AquaText.body1
              text={message}
              color={theme.colors.textSecondary}
              textAlign="center"
              style={styles.message}
            />

            {messageTertiary && (
              <AquaText.body1SemiBold
                text={messageTertiary}
                color={theme.colors.accentDanger}
                textAlign="center"
                style={styles.messageTertiary}
              />
            )}
          </View>

          {expandableDetails && (
            <View style={styles.detailsContainer}>
              <View
                style={[
                  styles.detailsCard,
                  {
                    backgroundColor: theme.colors.surfaceSecondary,
                    borderColor: theme.colors.surfaceBorderSecondary,
                  },
                ]}
              >
                <TouchableOpacity
                  style={styles.detailsHeader}
                  onPress={() => setIsDetailsExpanded(expanded => !expanded)}
                  activeOpacity={0.7}
                >
                  <AquaText.body1SemiBold text={t('details')} color={theme.colors.textPrimary} />
                  {isDetailsExpanded ? (
                    <AquaIcon.chevronUp size={18} color={theme.colors.textTertiary} />
                  ) : (
                    <AquaIcon.chevronDown size={18} color={theme.colors.textTertiary} />
                  )}
                </TouchableOpacity>

                {isDetailsExpanded && (
                  <View style={styles.detailsContent}>
                    <AquaText.body2Medium
                      text={expandableDetails}
                      color={theme.colors.textTertiary}
                      style={styles.detailsText}
                    />
                    <TouchableOpacity onPress={handleCopyDetails} activeOpacity={0.7}>
                      <AquaIcon.copy size={18} color={theme.colors.textTertiary} />
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            </View>
          )}

          <View style={styles.buttonContainer}>
            <AquaButton.primary
              text={primaryButtonText}
              onPress={onPrimaryButtonPress}
              variant={primaryButtonVariant}
              isLoading={isLoading}
              style={styles.button}
            />

            {secondaryButtonText && onSecondaryButtonPress ? (
              <>
                <View style={styles.buttonGap} />
                <AquaButton.secondary
                  text={secondaryButtonText}
                  onPress={onSecondaryButtonPress}
                  disabled={isLoading}
                  style={styles.button}
                />
              </>
            ) : null}
          </View>
        </View>
      )}
    </SheetShell>
  );
};

const styles = StyleSheet.create({
  bottomSheet: {
    left: 16,
    right: 16,
    borderRadius: 24,
  },
  sheetContent: {
    // No padding here, each section has its own padding
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 32,
    gap: 8,
    alignItems: 'center',
  },
  iconContainer: {
    marginBottom: spacing.m1,
  },
  illustrationContainer: {
    width: 88,
    height: 88,
    marginBottom: spacing.m1,
  },
  title: {
    fontSize: 24,
  },
  message: {
    lineHeight: AquaParagraphLineHeight.body1,
  },
  messageTertiary: {
    marginTop: 10,
  },
  buttonContainer: {
    paddingHorizontal: 16,
    paddingBottom: 24,
    paddingTop: 32,
  },
  button: {
    width: '100%',
  },
  buttonGap: {
    height: 16,
  },
  detailsContainer: {
    paddingHorizontal: 16,
    paddingTop: 24,
  },
  detailsCard: {
    borderWidth: 1,
    borderRadius: 8,
  },
  // The header carries the card's padding so the whole row, not just its text, takes the tap.
  detailsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
  },
  detailsContent: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 16,
    paddingHorizontal: 16,
    paddingBottom: 16,
  },
  detailsText: {
    flex: 1,
    lineHeight: AquaParagraphLineHeight.body2,
  },
});
