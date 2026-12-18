import React, { useState } from 'react';
import { Keyboard, ScrollView, StyleSheet, View, type ViewStyle } from 'react-native';
import { AquaButton } from '../Button/AquaButton';
import { AquaText } from '../Text/AquaText';
import { AquaTextField } from '../TextField/AquaTextField';
import { useTranslation, validateGiftCardContact } from '../../services';
import type { GiftCardContact, GiftCardPurchaseIntent } from '../../services';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme';

const MESSAGE_MAX_LENGTH = 3000;
const messageFieldStyle: ViewStyle = { height: 100 };

export interface GiftCardContactFormProps {
  intent: GiftCardPurchaseIntent;
  contact: GiftCardContact;
  onChange: (field: keyof GiftCardContact, value: string) => void;
  onContinue: () => void;
}

export const GiftCardContactForm: React.FC<GiftCardContactFormProps> = ({
  intent,
  contact,
  onChange,
  onContinue,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  // Errors appear after the first Next press; the email's also shows once the field is left.
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const [emailBlurred, setEmailBlurred] = useState(false);

  const errors = validateGiftCardContact(intent, contact);
  const emailError = hasSubmitted || emailBlurred ? errors.email : undefined;
  const recipientNameError = hasSubmitted ? errors.recipientName : undefined;
  const senderNameError = hasSubmitted ? errors.senderName : undefined;

  const handleNext = () => {
    setHasSubmitted(true);
    if (Object.keys(errors).length === 0) {
      Keyboard.dismiss();
      onContinue();
    }
  };

  const emailField = (label: string) => (
    <AquaTextField
      label={label}
      value={contact.email}
      onChangeText={text => onChange('email', text)}
      onBlur={() => setEmailBlurred(true)}
      error={emailError !== undefined}
      assistiveText={emailError ? t(emailError) : undefined}
      keyboardType="email-address"
      autoCapitalize="none"
      autoCorrect={false}
      autoComplete="email"
      debounceTime={0}
    />
  );

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {intent === 'gift' ? (
          <>
            <AquaTextField
              label={t('giftCardRecipientNameLabel')}
              value={contact.recipientName}
              onChangeText={text => onChange('recipientName', text)}
              error={recipientNameError !== undefined}
              assistiveText={recipientNameError ? t(recipientNameError) : undefined}
              autoCapitalize="words"
              autoCorrect={false}
              debounceTime={0}
            />
            {emailField(t('giftCardRecipientEmailLabel'))}
            <AquaTextField
              label={t('giftCardRecipientSenderNameLabel')}
              value={contact.senderName}
              onChangeText={text => onChange('senderName', text)}
              error={senderNameError !== undefined}
              assistiveText={senderNameError ? t(senderNameError) : undefined}
              autoCapitalize="words"
              autoCorrect={false}
              debounceTime={0}
            />
            <AquaTextField
              label={t('giftCardRecipientMessageLabel')}
              value={contact.message}
              onChangeText={text => onChange('message', text)}
              multiline
              style={messageFieldStyle}
              maxLength={MESSAGE_MAX_LENGTH}
              showCounter
              counterTextColor={theme.colors.textTertiary}
              debounceTime={0}
            />
          </>
        ) : (
          <>
            <View style={styles.intro}>
              <AquaText.body1SemiBold text={t('giftCardCheckoutEmailTitle')} />
              <AquaText.body2
                text={t('giftCardCheckoutEmailDescription')}
                color={theme.colors.textSecondary}
              />
            </View>
            {emailField(t('giftCardCheckoutEmail'))}
          </>
        )}
      </ScrollView>

      <View style={styles.footer}>
        <AquaButton.primary text={t('next')} onPress={handleNext} />
      </View>
    </View>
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
    padding: spacing.m1,
    gap: spacing.m1,
  },
  intro: {
    gap: spacing.s,
    marginBottom: spacing.s,
  },
  footer: {
    padding: spacing.m1,
  },
});
