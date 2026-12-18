import React, { useCallback } from 'react';
import { View, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { RootStackParamList } from '../../navigation/types';
import { useAquaTheme } from '../../theme/theme';
import { useAppNavigation, Routes } from '../../navigation';
import { useFeeRateInput, useTranslation } from '../../services';
import { AquaTopAppBar } from '../../components/AppBar/AquaTopAppBar';
import { FeeRateInputPanel } from '../../components/send/FeeRateInputPanel';
import { AquaButton } from '../../components/Button/AquaButton';
import { logger } from '../../utils/logger';

const LOG_TAG = 'CustomFeeScreen';

export const CustomFeeScreen: React.FC = () => {
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.CUSTOM_FEE>>();
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();

  const { minFeeRate, transactionVsize, onSelectFee, inputCurrency } = route.params;

  const { t } = useTranslation();

  const { feeRateInput, feeRate, isBelowMinimum, isValid, fiatFeeDisplay, handleKeyPress } =
    useFeeRateInput({ vsize: transactionVsize, minFeeRate, inputCurrency });

  const handleConfirm = useCallback(() => {
    if (!isValid) return;

    logger.log(LOG_TAG, `Custom fee selected: ${feeRate} Sat/vB`);

    onSelectFee(feeRate);

    navigation.goBack();
  }, [feeRate, isValid, navigation, onSelectFee]);

  const handleBack = useCallback(() => {
    navigation.goBack();
  }, [navigation]);

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['bottom']}
    >
      <AquaTopAppBar
        title={t('sendAssetReviewScreenConfirmCustomFeeButton')}
        showBackButton={true}
        onBackPressed={handleBack}
      />

      <View style={styles.content}>
        <FeeRateInputPanel
          feeRateInput={feeRateInput}
          fiatFeeDisplay={fiatFeeDisplay}
          isBelowMinimum={isBelowMinimum}
          minFeeRate={minFeeRate}
          onKeyPress={handleKeyPress}
        />

        <View style={styles.buttonContainer}>
          <AquaButton.primary text={t('confirm')} onPress={handleConfirm} disabled={!isValid} />
        </View>
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flex: 1,
    paddingHorizontal: 16,
  },
  buttonContainer: {
    marginTop: 16,
    marginBottom: 12,
  },
});
