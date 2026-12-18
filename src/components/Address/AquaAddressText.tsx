import React from 'react';
import { StyleProp, TextStyle } from 'react-native';

import { useAquaTheme } from '../../theme/theme';
import { AquaAddressTypography } from '../../theme/typography';
import { AquaColoredText, ColoredTextType } from '../ColoredText';

export interface AquaAddressTextProps {
  address: string;
  /** Defaults to textPrimary; list rows that subordinate the address pass textSecondary. */
  color?: string;
  /** Middle-ellipsis instead of wrapping. */
  truncate?: boolean;
  truncateLength?: number;
  shouldWrap?: boolean;
  style?: StyleProp<TextStyle>;
}

/** An address in the app's address typography, with its digits picked out. */
export const AquaAddressText: React.FC<AquaAddressTextProps> = ({
  address,
  color,
  truncate,
  truncateLength,
  shouldWrap,
  style,
}) => {
  const { theme } = useAquaTheme();

  return (
    <AquaColoredText
      text={address}
      colorType={ColoredTextType.COLORED_INTEGERS}
      style={{
        ...AquaAddressTypography.body2,
        color: color ?? theme.colors.textPrimary,
        ...(style as object),
      }}
      truncate={truncate}
      truncateLength={truncateLength}
      shouldWrap={shouldWrap}
    />
  );
};
