import React from 'react';
import {
  View,
  StyleSheet,
  AccessibilityState,
  TouchableOpacity,
  ViewStyle,
  TextStyle,
  TextLayoutEvent,
} from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';
import { AquaText } from '../Text/AquaText';
import { useDirectionStyle } from '../../theme/rtl';

export const AQUA_LIST_ITEM_SEPARATOR_HEIGHT = 1;

export interface AquaListItemProps {
  title: string;
  titleAccessory?: React.ReactNode;
  subtitle?: string;
  contentWidget?: React.ReactNode; // Custom content widget to replace subtitle
  titleTrailing?: string;
  subtitleTrailing?: string;
  iconLeading?: React.ReactNode;
  iconTrailing?: React.ReactNode;
  titleColor?: string;
  subtitleColor?: string;
  titleTrailingColor?: string;
  titleTrailingTextStyle?: TextStyle;
  subtitleTrailingColor?: string;
  backgroundColor?: string;
  selected?: boolean;
  onTap?: () => void;
  accessibilityState?: AccessibilityState;
  /** 0 removes the limit, as React Native's `numberOfLines` does. */
  titleMaxLines?: number;
  subtitleMaxLines?: number;
  onTitleTextLayout?: (event: TextLayoutEvent) => void;
  showSeparator?: boolean;
  style?: ViewStyle;
}

export const AquaListItem: React.FC<AquaListItemProps> = React.memo(
  ({
    title,
    titleAccessory,
    subtitle,
    contentWidget,
    titleTrailing,
    subtitleTrailing,
    iconLeading,
    iconTrailing,
    titleColor,
    subtitleColor,
    titleTrailingColor,
    titleTrailingTextStyle,
    subtitleTrailingColor,
    backgroundColor,
    selected = false,
    onTap,
    accessibilityState,
    titleMaxLines = 2,
    subtitleMaxLines = 3,
    onTitleTextLayout,
    showSeparator = false,
    style,
  }) => {
    const { theme } = useAquaTheme();

    const titleText = (
      <AquaText.body1SemiBold
        text={title}
        color={titleColor ?? theme.colors.textPrimary}
        numberOfLines={titleMaxLines}
        onTextLayout={onTitleTextLayout}
        style={titleAccessory ? styles.titleBesideAccessory : undefined}
      />
    );

    const content = (
      <View>
        <View
          style={[
            styles.outerContainer,
            useDirectionStyle(),
            { backgroundColor: backgroundColor ?? theme.colors.surfacePrimary },
            style,
          ]}
        >
          <View
            style={[
              styles.innerContainer,
              selected && {
                backgroundColor: theme.colors.surfaceSelected,
                borderColor: theme.colors.surfaceBorderSelected,
                borderWidth: 1,
              },
            ]}
          >
            {iconLeading && (
              <>
                {iconLeading}
                <View style={{ width: 16 }} />
              </>
            )}
            <View style={styles.contentContainer}>
              {titleAccessory ? (
                <View style={styles.titleRow}>
                  {titleText}
                  {titleAccessory}
                </View>
              ) : (
                titleText
              )}
              {contentWidget ? (
                contentWidget
              ) : subtitle ? (
                <AquaText.body2Medium
                  text={subtitle}
                  style={{
                    color: subtitleColor ?? theme.colors.textSecondary,
                  }}
                  numberOfLines={subtitleMaxLines}
                />
              ) : null}
            </View>
            <View style={styles.trailingContainer}>
              {titleTrailing && (
                <AquaText.body1SemiBold
                  text={titleTrailing}
                  style={{
                    ...titleTrailingTextStyle,
                    color: titleTrailingColor ?? theme.colors.textSecondary,
                  }}
                />
              )}
              {subtitleTrailing && (
                <AquaText.body2Medium
                  text={subtitleTrailing}
                  style={{
                    color: subtitleTrailingColor ?? theme.colors.textSecondary,
                  }}
                />
              )}
            </View>
            {iconTrailing && (
              <>
                <View style={{ width: 16 }} />
                {iconTrailing}
              </>
            )}
          </View>
        </View>
        {showSeparator && (
          <View
            style={[styles.separator, { backgroundColor: theme.colors.surfaceBorderPrimary }]}
          />
        )}
      </View>
    );

    if (onTap) {
      return (
        <TouchableOpacity
          onPress={onTap}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityState={accessibilityState}
        >
          {content}
        </TouchableOpacity>
      );
    }

    return content;
  },
);

const styles = StyleSheet.create({
  outerContainer: {
    padding: 4,
  },
  innerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 4,
  },
  contentContainer: {
    flex: 1,
    rowGap: spacing.xs,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    columnGap: spacing.xs,
  },
  titleBesideAccessory: {
    flexShrink: 1,
  },
  trailingContainer: {
    alignItems: 'flex-end',
    rowGap: spacing.xs,
  },
  separator: {
    height: AQUA_LIST_ITEM_SEPARATOR_HEIGHT,
    marginStart: 0,
  },
});
