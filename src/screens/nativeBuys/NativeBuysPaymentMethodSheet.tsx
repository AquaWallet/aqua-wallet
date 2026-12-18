import React from 'react';
import { View, StyleSheet } from 'react-native';
import { AquaBottomSheet, AquaListItem } from '../../components';
import { spacing } from '../../theme/spacing';
import { useTranslation, formatPaymentMethodLabel } from '../../services';
import type { NativeBuysQuoteMethod } from '../../services/nativeBuys/types';

export interface NativeBuysPaymentMethodSheetProps {
  visible: boolean;
  onClose: () => void;
  methods: NativeBuysQuoteMethod[];
  selectedMethod: string | null;
  onSelect: (method: string) => void;
}

export const NativeBuysPaymentMethodSheet: React.FC<NativeBuysPaymentMethodSheetProps> = ({
  visible,
  onClose,
  methods,
  selectedMethod,
  onSelect,
}) => {
  const { t } = useTranslation();

  return (
    <AquaBottomSheet visible={visible} onClose={onClose} title={t('nativeBuysSelectPaymentMethod')}>
      <View style={styles.list}>
        {methods.map((method, index) => (
          <AquaListItem
            key={method.type}
            title={formatPaymentMethodLabel(method.type, t)}
            selected={method.type === selectedMethod}
            onTap={() => {
              onSelect(method.type);
              onClose();
            }}
            showSeparator={index < methods.length - 1}
          />
        ))}
      </View>
    </AquaBottomSheet>
  );
};

const styles = StyleSheet.create({
  list: {
    paddingHorizontal: spacing.m1,
  },
});
