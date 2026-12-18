import React from 'react';
import {
  Text as RNText,
  TextStyle,
  TextProps as RNTextProps,
  type HostInstance,
} from 'react-native';
import { AquaTypography } from '../../theme/typography';
import { useAquaTheme } from '../../theme/theme';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../utils/fontScale';

export interface AquaTextProps extends Omit<RNTextProps, 'style' | 'children'> {
  text?: string;
  color?: string;
  size?: number;
  maxLines?: number;
  textAlign?: TextStyle['textAlign'];
  height?: number;
  style?: TextStyle;
  children?: React.ReactNode;
}

const createTextVariant = (typographyStyle: TextStyle) => {
  return React.forwardRef<HostInstance, AquaTextProps>(
    ({ text, color, size, maxLines, textAlign, height, style, children, ...props }, ref) => {
      const { theme } = useAquaTheme();

      const textStyle: TextStyle = {
        ...typographyStyle,
        color: color || theme.colors.textPrimary,
        // `left` resolves against the node's layout direction, preserving correct alignment in RTL
        textAlign: 'left',
        paddingVertical: 2,
        marginVertical: -2,
        includeFontPadding: false,
        ...(size && { fontSize: size }),
        ...(textAlign && { textAlign }),
        ...(height && { lineHeight: height }),
        ...style,
      };

      return (
        <RNText
          ref={ref}
          numberOfLines={maxLines}
          ellipsizeMode="tail"
          style={textStyle}
          maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
          {...props}
        >
          {children ?? text}
        </RNText>
      );
    },
  );
};

export const AquaText = {
  h1: createTextVariant(AquaTypography.h1),
  h2: createTextVariant(AquaTypography.h2),
  h3: createTextVariant(AquaTypography.h3),
  h4: createTextVariant(AquaTypography.h4),
  h5: createTextVariant(AquaTypography.h5),
  subtitle: createTextVariant(AquaTypography.subtitle),
  body1: createTextVariant(AquaTypography.body1),
  body2: createTextVariant(AquaTypography.body2),
  caption1: createTextVariant(AquaTypography.caption1),
  caption2: createTextVariant(AquaTypography.caption2),

  h1Medium: createTextVariant(AquaTypography.h1Medium),
  h2Medium: createTextVariant(AquaTypography.h2Medium),
  h3Medium: createTextVariant(AquaTypography.h3Medium),
  h4Medium: createTextVariant(AquaTypography.h4Medium),
  h5Medium: createTextVariant(AquaTypography.h5Medium),
  subtitleMedium: createTextVariant(AquaTypography.subtitleMedium),
  body1Medium: createTextVariant(AquaTypography.body1Medium),
  body2Medium: createTextVariant(AquaTypography.body2Medium),
  caption1Medium: createTextVariant(AquaTypography.caption1Medium),
  caption2Medium: createTextVariant(AquaTypography.caption2Medium),

  h1SemiBold: createTextVariant(AquaTypography.h1SemiBold),
  h2SemiBold: createTextVariant(AquaTypography.h2SemiBold),
  h3SemiBold: createTextVariant(AquaTypography.h3SemiBold),
  h4SemiBold: createTextVariant(AquaTypography.h4SemiBold),
  h5SemiBold: createTextVariant(AquaTypography.h5SemiBold),
  subtitleSemiBold: createTextVariant(AquaTypography.subtitleSemiBold),
  body1SemiBold: createTextVariant(AquaTypography.body1SemiBold),
  body2SemiBold: createTextVariant(AquaTypography.body2SemiBold),
  caption1SemiBold: createTextVariant(AquaTypography.caption1SemiBold),
  caption2SemiBold: createTextVariant(AquaTypography.caption2SemiBold),
};
