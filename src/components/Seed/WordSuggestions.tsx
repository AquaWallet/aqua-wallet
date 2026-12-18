import React from 'react';
import { View, StyleSheet, TouchableOpacity } from 'react-native';
import { AquaText } from '../Text/AquaText';
import { useAquaTheme } from '../../theme/theme';

export interface WordSuggestionsProps {
  suggestions: string[];
  onSelectWord: (word: string) => void;
}

export const WordSuggestions: React.FC<WordSuggestionsProps> = ({ suggestions, onSelectWord }) => {
  const { theme } = useAquaTheme();

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: theme.colors.surfacePrimary, // Changed from surfaceBorderPrimary for visibility
        },
      ]}
    >
      {suggestions.length === 0 ? (
        <View style={[styles.emptyPlaceholder, { backgroundColor: theme.colors.surfacePrimary }]} />
      ) : (
        suggestions.map((word, index) => (
          <React.Fragment key={word}>
            {index > 0 && (
              <View
                style={[styles.separator, { backgroundColor: theme.colors.surfaceBorderPrimary }]}
              />
            )}
            <TouchableOpacity
              style={[
                styles.suggestionButton,
                {
                  backgroundColor: theme.colors.surfacePrimary,
                },
              ]}
              onPress={() => onSelectWord(word)}
              activeOpacity={0.7}
            >
              <AquaText.body2SemiBold
                text={word.toLowerCase()}
                color={theme.colors.textPrimary}
                numberOfLines={1}
              />
            </TouchableOpacity>
          </React.Fragment>
        ))
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
    height: 48, // Fixed height to always show the bar
  },
  separator: {
    width: 1,
    alignSelf: 'stretch',
  },
  suggestionButton: {
    flex: 1,
    flexGrow: 1,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyPlaceholder: {
    flex: 1,
  },
});
