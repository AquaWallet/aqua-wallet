import React, { useState } from 'react';
import {
  StyleSheet,
  TouchableOpacity,
  View,
  type TextLayoutEvent,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { AquaText } from '../Text/AquaText';

const UNDERLINE_THICKNESS = 1.5;
const UNDERLINE_GAP = 2;
const HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 };

export interface AquaLinkProps {
  text: string;
  /** Omit when a parent touchable already handles the press. */
  onPress?: () => void;
  color?: string;
  variant?: keyof typeof AquaText;
  /** Set when the link is nested inside an AquaText paragraph. */
  inline?: boolean;
  textStyle?: TextStyle;
  style?: ViewStyle;
  accessibilityLabel?: string;
}

type UnderlineLine = Pick<
  TextLayoutEvent['nativeEvent']['lines'][number],
  'x' | 'y' | 'width' | 'ascender'
>;

const sameLines = (a: readonly UnderlineLine[], b: readonly UnderlineLine[]) =>
  a.length === b.length &&
  a.every(
    (line, i) =>
      line.x === b[i].x &&
      line.y === b[i].y &&
      line.width === b[i].width &&
      line.ascender === b[i].ascender,
  );

const baselineOf = (line: UnderlineLine) => line.y + line.ascender;

// Native underlines have no thickness/offset control, so we draw our own. A View nested in a Text
// sits with its bottom on the baseline, hence the inline height clamp.
export const AquaLink: React.FC<AquaLinkProps> = ({
  text,
  onPress,
  color,
  variant = 'body2Medium',
  inline = false,
  textStyle,
  style,
  accessibilityLabel,
}) => {
  const { theme } = useAquaTheme();
  const [lines, setLines] = useState<readonly UnderlineLine[]>([]);

  const linkColor = color ?? theme.colors.accentBrand;
  const Label = AquaText[variant];

  const handleTextLayout = (event: TextLayoutEvent) => {
    const measured = event.nativeEvent.lines;
    setLines(current => (sameLines(current, measured) ? current : measured));
  };

  const containerStyle = [inline && lines.length > 0 && { height: baselineOf(lines[0]) }, style];

  const content = (
    <>
      <Label
        text={text}
        color={linkColor}
        style={textStyle}
        maxLines={inline ? 1 : undefined}
        onTextLayout={handleTextLayout}
      />
      {lines.map((line, index) => (
        <View
          key={index}
          pointerEvents="none"
          style={[
            styles.underline,
            {
              top: baselineOf(line) + UNDERLINE_GAP,
              left: line.x,
              width: line.width,
              backgroundColor: linkColor,
            },
          ]}
        />
      ))}
    </>
  );

  if (!onPress) {
    return <View style={containerStyle}>{content}</View>;
  }

  return (
    <TouchableOpacity
      onPress={onPress}
      hitSlop={HIT_SLOP}
      accessibilityRole="link"
      accessibilityLabel={accessibilityLabel ?? text}
      style={containerStyle}
    >
      {content}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  underline: {
    position: 'absolute',
    height: UNDERLINE_THICKNESS,
  },
});
