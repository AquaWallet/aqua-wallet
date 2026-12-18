import React from 'react';
import { View, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAquaTheme } from '../../theme/theme';
import { AquaTopAppBar } from '../../components';

interface TransactionDetailsLayoutProps {
  title: string;
  onBack: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export const TransactionDetailsLayout: React.FC<TransactionDetailsLayoutProps> = ({
  title,
  onBack,
  children,
  footer,
}) => {
  const { theme } = useAquaTheme();

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar title={title} onBackPressed={onBack} />
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        bounces={true}
        keyboardShouldPersistTaps="handled"
      >
        {children}
        <View style={styles.bottomPadding} />
      </ScrollView>
      {footer && (
        <View style={[styles.footer, { backgroundColor: theme.colors.glassBackground }]}>
          {footer}
        </View>
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  bottomPadding: {
    height: 24,
  },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 32,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
  },
});
