import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AquaText } from '../../components';
import { AquaPrimitiveColors, withOpacity } from '../../theme/colors';

export interface ProcessingScreenProps {
  title: string;
  onClose?: () => void;
}

interface LoadingTitleProps {
  text: string;
}

export const LOADING_DOT_COUNT = 3;
export const LOADING_DOT_STEP_MS = 500;

const TRAILING_ELLIPSIS = /[.…]+$/;

const TITLE_COLOR = AquaPrimitiveColors.palatinateBlue750;

export const LoadingTitle: React.FC<LoadingTitleProps> = ({ text }) => {
  const [visibleDots, setVisibleDots] = useState(1);

  useEffect(() => {
    const timer = setInterval(
      () => setVisibleDots(count => (count % LOADING_DOT_COUNT) + 1),
      LOADING_DOT_STEP_MS,
    );
    return () => clearInterval(timer);
  }, []);

  return (
    <View style={styles.container}>
      <AquaText.h4SemiBold color={TITLE_COLOR} textAlign="center">
        {text.replace(TRAILING_ELLIPSIS, '')}
        {'.'.repeat(visibleDots)}
        <Text style={styles.hiddenDots}>{'.'.repeat(LOADING_DOT_COUNT - visibleDots)}</Text>
      </AquaText.h4SemiBold>
    </View>
  );
};

const styles = StyleSheet.create({
  // Not shrink-wrapped: Arabic headings wrap early on Android.
  container: {
    alignSelf: 'stretch',
    paddingHorizontal: 32,
  },
  // Android ignores 'transparent' on a nested span.
  hiddenDots: {
    color: withOpacity(TITLE_COLOR, 0),
  },
});
