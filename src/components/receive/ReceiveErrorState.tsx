import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';
import { EmptyListState } from '../EmptyListState/EmptyListState';
import { AquaButton } from '../Button/AquaButton';
import { AquaIcon } from '../Icon';
import { useIsKnownOffline, useTranslation } from '../../services';

interface ReceiveErrorStateProps {
  title: string;
  message: string;
  onRetry: () => void;
  onCancel?: () => void;
}

export const ReceiveErrorState: React.FC<ReceiveErrorStateProps> = ({
  title,
  message,
  onRetry,
  onCancel,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();

  return (
    <View style={styles.wrapper}>
      <EmptyListState
        paddingTop={spacing.xl1}
        icon={<AquaIcon.warning color={theme.colors.textInverse} size={24} />}
        iconVariant="warning"
        title={title}
        subtitle={message}
        paragraphSubtitle
      />
      <View style={styles.footer}>
        <AquaButton.primary text={t('tryAgain')} onPress={onRetry} />
        {onCancel && <AquaButton.secondary text={t('cancel')} onPress={onCancel} />}
      </View>
    </View>
  );
};

type ReceiveAddressErrorStateProps = Pick<ReceiveErrorStateProps, 'onRetry' | 'onCancel'>;

export const ReceiveAddressErrorState: React.FC<ReceiveAddressErrorStateProps> = ({
  onRetry,
  onCancel,
}) => {
  const { t } = useTranslation();
  const isKnownOffline = useIsKnownOffline();
  // Taken when the error shows, so reconnecting doesn't relabel the failure without a retry.
  const [isOffline] = useState(isKnownOffline);

  return (
    <ReceiveErrorState
      title={isOffline ? t('connectionStatusOffline') : t('somethingWentWrongTitle')}
      message={isOffline ? t('errorNoInternetConnection') : t('receiveAddressLoadError')}
      onRetry={onRetry}
      onCancel={onCancel}
    />
  );
};

const styles = StyleSheet.create({
  wrapper: {
    flex: 1,
    justifyContent: 'space-between',
  },
  footer: {
    paddingBottom: 11,
    gap: spacing.m1,
  },
});
