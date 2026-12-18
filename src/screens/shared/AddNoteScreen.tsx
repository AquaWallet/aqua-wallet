import React, { useState, useCallback } from 'react';
import { View, StyleSheet, Keyboard, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { RootStackParamList } from '../../navigation/types';
import { useAquaTheme } from '../../theme/theme';
import { useAppNavigation, Routes } from '../../navigation';
import { useTranslation } from '../../services';
import { AquaTopAppBar } from '../../components/AppBar/AquaTopAppBar';
import { AquaTextField } from '../../components/TextField/AquaTextField';
import { AquaButton } from '../../components/Button/AquaButton';

const MAX_NOTE_LENGTH = 200;

export const AddNoteScreen: React.FC = () => {
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.ADD_NOTE>>();
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const navigation = useAppNavigation();

  const { initialNote, onSave } = route.params;

  const [text, setText] = useState(initialNote || '');

  const handleBack = useCallback(() => {
    navigation.goBack();
  }, [navigation]);

  const handleSave = useCallback(() => {
    Keyboard.dismiss();
    onSave(text.trim());
    navigation.goBack();
  }, [onSave, text, navigation]);

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar
        title={initialNote ? t('addNoteModalEditTitle') : t('addNoteModalTitle')}
        showBackButton={true}
        onBackPressed={handleBack}
      />

      <KeyboardAvoidingView
        style={styles.content}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.fieldContainer}>
          <AquaTextField
            placeholder={t('addNoteModalPlaceholder')}
            placeholderTextColor={theme.colors.textSecondary}
            value={text}
            onChangeText={setText}
            maxLength={MAX_NOTE_LENGTH}
            showCounter={true}
            counterTextColor={theme.colors.textTertiary}
            multiline={true}
            forceFocus={true}
            debounceTime={0}
            style={styles.textField}
          />
        </View>

        <View style={styles.buttonContainer}>
          <AquaButton.primary text={t('save')} onPress={handleSave} />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flex: 1,
  },
  fieldContainer: {
    flex: 1,
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  textField: {
    height: 100,
  },
  buttonContainer: {
    padding: 16,
  },
});
