import React, { useMemo } from 'react';
import { Text, TextStyle, TextProps } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { MAX_FONT_SIZE_MULTIPLIER } from '../../utils/fontScale';
import { ZERO_WIDTH_SPACE } from '../../services';
import {
  FORCE_LTR_TEXT_STYLE,
  forceLTRText,
  LTR_ISOLATE_START,
  LTR_ISOLATE_END,
} from '../../theme/rtl';

export enum ColoredTextType {
  DEFAULT = 'default',
  COLORED_INTEGERS = 'coloredIntegers',
}

export interface AquaColoredTextProps {
  text: string;
  style?: TextStyle;
  colorType?: ColoredTextType;
  textAlign?: 'left' | 'center' | 'right' | 'auto';
  maxLines?: number;
  shouldWrap?: boolean;
  /** Enable middle-ellipsis truncation for long text */
  truncate?: boolean;
  /** Only used when truncate is true. */
  truncateLength?: number;
  textBreakStrategy?: TextProps['textBreakStrategy'];
  onTextLayout?: TextProps['onTextLayout'];
  ellipsizeMode?: TextProps['ellipsizeMode'];
}

interface TextPart {
  text: string;
  isColored: boolean;
}

const parseTextParts = (text: string, colorType: ColoredTextType): TextPart[] => {
  if (colorType === ColoredTextType.DEFAULT) {
    return [{ text, isColored: false }];
  }

  if (colorType === ColoredTextType.COLORED_INTEGERS) {
    const parts: TextPart[] = [];
    const pattern = /\d+/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = pattern.exec(text)) !== null) {
      if (match.index > lastIndex) {
        parts.push({
          text: text.substring(lastIndex, match.index),
          isColored: false,
        });
      }

      parts.push({
        text: match[0],
        isColored: true,
      });

      lastIndex = pattern.lastIndex;
    }

    if (lastIndex < text.length) {
      parts.push({
        text: text.substring(lastIndex),
        isColored: false,
      });
    }

    return parts;
  }

  return [{ text, isColored: false }];
};

const truncateMiddle = (text: string, maxLength: number = 50): string => {
  if (text.length <= maxLength) {
    return text;
  }

  const ellipsis = '…';
  const sideLength = Math.floor((maxLength - ellipsis.length) / 2);
  const prefix = text.substring(0, sideLength);
  const suffix = text.substring(text.length - sideLength);

  return `${prefix}${ellipsis}${suffix}`;
};

export const AquaColoredText: React.FC<AquaColoredTextProps> = ({
  text,
  style,
  colorType = ColoredTextType.DEFAULT,
  textAlign = 'left',
  maxLines,
  shouldWrap = false,
  truncate = false,
  truncateLength = 20,
  textBreakStrategy,
  onTextLayout,
  ellipsizeMode,
}) => {
  const { theme } = useAquaTheme();

  const parts = useMemo(() => parseTextParts(text, colorType), [text, colorType]);

  const isTruncated = truncate && text.length > truncateLength;

  const displayParts = useMemo(() => {
    if (!isTruncated) {
      return parts;
    }
    const truncatedParts = parseTextParts(truncateMiddle(text, truncateLength), colorType);
    return truncatedParts.map((part, index) => ({
      ...part,
      text:
        Array.from(part.text).join(ZERO_WIDTH_SPACE) +
        (index < truncatedParts.length - 1 ? ZERO_WIDTH_SPACE : ''),
    }));
  }, [isTruncated, text, truncateLength, colorType, parts]);

  // Addresses, tx hashes, and invoices — always technical strings, never prose — must stay LTR
  // regardless of the active language.
  const textStyle: TextStyle = {
    includeFontPadding: false,
    ...style,
    textAlign: textAlign === 'auto' ? undefined : textAlign,
    ...FORCE_LTR_TEXT_STYLE,
  };

  if (colorType === ColoredTextType.DEFAULT || displayParts.length === 1) {
    return (
      <Text
        style={textStyle}
        numberOfLines={maxLines}
        ellipsizeMode={ellipsizeMode ?? (shouldWrap ? 'middle' : 'tail')}
        textBreakStrategy={textBreakStrategy}
        onTextLayout={onTextLayout}
        maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
      >
        {forceLTRText(displayParts[0].text)}
      </Text>
    );
  }

  return (
    <Text
      style={textStyle}
      numberOfLines={maxLines}
      ellipsizeMode={ellipsizeMode ?? (shouldWrap ? 'middle' : 'tail')}
      textBreakStrategy={textBreakStrategy}
      onTextLayout={onTextLayout}
      maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
    >
      {LTR_ISOLATE_START}
      {displayParts.map((part, index) => (
        <Text
          key={`${index}-${part.text}`}
          style={part.isColored ? { color: theme.colors.accentBrand } : undefined}
        >
          {part.text}
        </Text>
      ))}
      {LTR_ISOLATE_END}
    </Text>
  );
};
