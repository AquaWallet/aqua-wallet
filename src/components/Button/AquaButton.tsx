import React, { useCallback, useState } from 'react';
import {
  TouchableOpacity,
  View,
  ActivityIndicator,
  StyleSheet,
  ViewStyle,
  TextStyle,
  GestureResponderEvent,
} from 'react-native';
import { AquaText } from '../Text/AquaText';
import { WaveLoading, useWaveLoading } from '../Animated/WaveLoading';
import { useAquaTheme } from '../../theme/theme';
import { AquaTypography } from '../../theme/typography';

const BUTTON_HEIGHT_LARGE = 56;
const BUTTON_HEIGHT_SMALL = 34;
const BUTTON_BORDER_RADIUS = 8;

export type AquaButtonSize = 'small' | 'large';
export type AquaButtonVariant = 'normal' | 'error' | 'success' | 'warning';

interface BaseAquaButtonProps {
  text: string;
  onPress?: (event: GestureResponderEvent) => void;
  icon?: React.ReactNode;
  size?: AquaButtonSize;
  isLoading?: boolean;
  /** Disabled while the screen is still loading data: shows the loading state at 50% opacity. */
  isFetching?: boolean;
  isInverted?: boolean;
  disabled?: boolean;
  style?: ViewStyle;
  /** Override text color for non-themed screens */
  textColor?: string;
  /** Override background color for non-themed screens */
  backgroundColor?: string;
  /** Override border color (adds 1px border) for non-themed screens */
  borderColor?: string;
}

interface PrimaryButtonProps extends BaseAquaButtonProps {
  variant?: AquaButtonVariant;
}

interface SecondaryButtonProps extends BaseAquaButtonProps {
  variant?: AquaButtonVariant;
}

// eslint-disable-next-line @typescript-eslint/no-empty-object-type
interface TertiaryButtonProps extends BaseAquaButtonProps {}

// eslint-disable-next-line @typescript-eslint/no-empty-object-type
interface UtilityButtonProps extends BaseAquaButtonProps {}

type AquaButtonType = 'primary' | 'secondary' | 'tertiary' | 'utility' | 'utilitySecondary';

interface InternalButtonProps extends BaseAquaButtonProps {
  buttonType: AquaButtonType;
  variant?: AquaButtonVariant;
}

const AquaButtonComponent: React.FC<InternalButtonProps> = ({
  text,
  onPress,
  icon,
  size = 'large',
  isLoading = false,
  isFetching = false,
  isInverted = false,
  disabled = false,
  buttonType,
  variant = 'normal',
  style,
  textColor: textColorOverride,
  backgroundColor: backgroundColorOverride,
  borderColor: borderColorOverride,
}) => {
  const { theme } = useAquaTheme();
  const isSmall = size === 'small' || buttonType === 'utility' || buttonType === 'utilitySecondary';
  const isUtility = buttonType === 'utility' || buttonType === 'utilitySecondary';
  const hasWaveLoading =
    !isSmall &&
    (buttonType === 'primary' || buttonType === 'secondary') &&
    variant === 'normal' &&
    !isInverted &&
    !backgroundColorOverride;
  const { isWaveVisible, handleWaveHidden } = useWaveLoading(
    hasWaveLoading && (isLoading || isFetching),
  );
  const [isFetchWave, setIsFetchWave] = useState(false);
  if (isLoading && isFetchWave) {
    setIsFetchWave(false);
  } else if (!isLoading && isFetching && !isFetchWave) {
    setIsFetchWave(true);
  }
  const handleFetchWaveHidden = useCallback(() => {
    handleWaveHidden();
    setIsFetchWave(false);
  }, [handleWaveHidden]);
  const isDimmed = isWaveVisible ? isFetchWave : disabled || isFetching;

  const getVariantColor = (): string => {
    switch (variant) {
      case 'error':
        return theme.colors.accentDanger;
      case 'success':
        return theme.colors.accentSuccess;
      case 'warning':
        return theme.colors.accentWarning;
      default:
        return theme.colors.accentBrand;
    }
  };

  // Determine colors based on button type and variant
  // Figma: disabled uses opacity: 0.5 on the entire button, so colors stay the same
  const getBackgroundColor = (): string => {
    switch (buttonType) {
      case 'primary':
        return isInverted ? theme.colors.textInverse : getVariantColor();
      case 'secondary':
        return `${getVariantColor()}29`; // 16% opacity
      case 'tertiary':
        return 'transparent';
      case 'utility':
        return isInverted ? theme.colors.textPrimary : theme.colors.surfacePrimary;
      case 'utilitySecondary':
        return theme.colors.surfaceSecondary;
      default:
        return theme.colors.accentBrand;
    }
  };

  const getForegroundColor = (): string => {
    if (buttonType === 'primary') {
      return isInverted ? getVariantColor() : theme.colors.textInverse;
    }
    if (buttonType === 'secondary') {
      return getVariantColor();
    }
    if (buttonType === 'tertiary' || buttonType === 'utilitySecondary') {
      return isInverted ? theme.colors.surfacePrimary : theme.colors.textPrimary;
    }
    if (buttonType === 'utility') {
      return isInverted ? theme.colors.surfacePrimary : theme.colors.textPrimary;
    }
    return theme.colors.textPrimary;
  };

  const getPaddingHorizontal = (): number => {
    if (isUtility) {
      return 16; // Figma: spacing/m1
    }
    return isSmall ? 24 : 32; // Figma: spacing/m2 (small) / spacing/m3 (large)
  };

  const buttonStyle: ViewStyle = {
    height: isSmall ? BUTTON_HEIGHT_SMALL : BUTTON_HEIGHT_LARGE,
    backgroundColor: backgroundColorOverride ?? getBackgroundColor(),
    borderRadius: BUTTON_BORDER_RADIUS,
    paddingHorizontal: getPaddingHorizontal(),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    ...(borderColorOverride ? { borderWidth: 1, borderColor: borderColorOverride } : {}),
    // Figma: only Utility Primary has shadow
    ...(buttonType === 'utility' ? theme.boxShadow : {}),
    ...style,
  };

  const textStyle: TextStyle = {
    color: textColorOverride ?? getForegroundColor(),
    ...(isSmall ? AquaTypography.body2SemiBold : AquaTypography.body1SemiBold),
  };

  const loadingIndicatorColor =
    textColorOverride ??
    (buttonType === 'primary'
      ? getForegroundColor()
      : buttonType === 'secondary'
      ? theme.colors.accentBrand
      : theme.colors.textPrimary);

  const renderContent = () => {
    if (isWaveVisible) {
      return <View style={styles.loadingContainer} />;
    }

    if (isLoading || isFetching) {
      return (
        <View style={styles.loadingContainer}>
          <ActivityIndicator color={loadingIndicatorColor} />
        </View>
      );
    }

    const TextComponent = isSmall ? AquaText.body2SemiBold : AquaText.body1SemiBold;

    if (icon) {
      return (
        <View style={styles.iconContainer}>
          {icon}
          <View style={styles.iconSpacer} />
          <TextComponent text={text} style={textStyle} maxLines={1} />
        </View>
      );
    }

    return <TextComponent text={text} style={textStyle} maxLines={1} />;
  };

  const button = (
    <TouchableOpacity
      style={buttonStyle}
      onPress={onPress}
      disabled={disabled || isLoading || isFetching}
      activeOpacity={0.7}
    >
      {isWaveVisible && (
        <WaveLoading
          isLoading={isLoading || isFetching}
          backColor={
            buttonType === 'primary'
              ? theme.colors.accentBrandWaveSubtle
              : theme.colors.accentBrandTransparent
          }
          frontColor={
            buttonType === 'primary'
              ? theme.colors.accentBrandWave
              : theme.colors.accentBrandTransparent
          }
          borderRadius={BUTTON_BORDER_RADIUS}
          onHidden={handleFetchWaveHidden}
        />
      )}
      {renderContent()}
    </TouchableOpacity>
  );

  // Match Figma's group opacity so the disabled label isn't dimmed twice.
  if (isDimmed) {
    return (
      <View style={styles.disabledGroup} needsOffscreenAlphaCompositing>
        {button}
      </View>
    );
  }

  return button;
};

export const AquaButton = {
  primary: (props: PrimaryButtonProps) => <AquaButtonComponent {...props} buttonType="primary" />,
  secondary: (props: SecondaryButtonProps) => (
    <AquaButtonComponent {...props} buttonType="secondary" />
  ),
  tertiary: (props: TertiaryButtonProps) => (
    <AquaButtonComponent {...props} buttonType="tertiary" />
  ),
  utility: (props: UtilityButtonProps) => (
    <AquaButtonComponent {...props} buttonType="utility" size="small" />
  ),
  utilitySecondary: (props: UtilityButtonProps) => (
    <AquaButtonComponent {...props} buttonType="utilitySecondary" size="small" />
  ),
};

const styles = StyleSheet.create({
  disabledGroup: {
    opacity: 0.5,
  },
  loadingContainer: {
    minWidth: 120,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconSpacer: {
    width: 8,
  },
});
