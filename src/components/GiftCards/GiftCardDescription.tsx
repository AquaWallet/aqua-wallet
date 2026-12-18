import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useLaunchUrl } from '../../hooks';
import type { GiftCardDescriptionBlock, GiftCardDescriptionPart } from '../../services';
import { spacing } from '../../theme';
import { useAquaTheme } from '../../theme/theme';
import { AquaParagraphLineHeight } from '../../theme/typography';
import { AquaText } from '../Text/AquaText';

const DescriptionLink: React.FC<{ text: string; url: string }> = ({ text, url }) => {
  const { theme } = useAquaTheme();
  const openUrl = useLaunchUrl(url);

  // A nested Text keeps the link inline and inherits the paragraph's typography.
  return (
    <Text
      onPress={openUrl}
      accessibilityRole="link"
      style={[styles.link, { color: theme.colors.accentBrand }]}
    >
      {text}
    </Text>
  );
};

const Parts: React.FC<{ parts: GiftCardDescriptionPart[] }> = ({ parts }) => (
  <>
    {parts.map((part, index) =>
      part.url ? (
        <DescriptionLink key={index} text={part.text} url={part.url} />
      ) : (
        <React.Fragment key={index}>{part.text}</React.Fragment>
      ),
    )}
  </>
);

function spaceAbove(
  block: GiftCardDescriptionBlock,
  previous: GiftCardDescriptionBlock | undefined,
): number {
  if (!previous) return 0;
  if (previous.kind === 'heading') return spacing.s;
  if (block.kind === 'listItem' && previous.kind === 'listItem') return spacing.s;
  return spacing.m1;
}

export interface GiftCardDescriptionProps {
  blocks: GiftCardDescriptionBlock[];
}

export const GiftCardDescription: React.FC<GiftCardDescriptionProps> = ({ blocks }) => {
  const { theme } = useAquaTheme();

  return (
    <View>
      {blocks.map((block, index) => {
        const marginTop = spaceAbove(block, blocks[index - 1]);
        if (block.kind === 'heading') {
          return (
            <AquaText.body1SemiBold
              key={index}
              color={theme.colors.textPrimary}
              style={{ marginTop }}
            >
              <Parts parts={block.parts} />
            </AquaText.body1SemiBold>
          );
        }
        if (block.kind === 'listItem') {
          return (
            <View key={index} style={[styles.listItem, { marginTop }]}>
              <AquaText.body1
                text={block.marker}
                color={theme.colors.textSecondary}
                style={styles.marker}
              />
              <AquaText.body1
                color={theme.colors.textSecondary}
                style={{ ...styles.paragraph, ...styles.listItemBody }}
              >
                <Parts parts={block.parts} />
              </AquaText.body1>
            </View>
          );
        }
        return (
          <AquaText.body1
            key={index}
            color={theme.colors.textSecondary}
            style={{ ...styles.paragraph, marginTop }}
          >
            <Parts parts={block.parts} />
          </AquaText.body1>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  link: {
    textDecorationLine: 'underline',
  },
  paragraph: {
    lineHeight: AquaParagraphLineHeight.body1,
  },
  listItem: {
    flexDirection: 'row',
  },
  // Wide enough for a two-digit number, so numbered and bulleted text line up.
  marker: {
    lineHeight: AquaParagraphLineHeight.body1,
    minWidth: spacing.m2,
  },
  listItemBody: {
    flex: 1,
  },
});
