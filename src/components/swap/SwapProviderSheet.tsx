import React from 'react';
import { View, StyleSheet, TouchableOpacity } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';
import { useTranslation } from '../../services';
import { ServiceType } from '../../services/swap/types';
import { AquaBottomSheet } from '../BottomSheet/AquaBottomSheet';
import { AquaText } from '../Text/AquaText';
import { SWAP_PROVIDER_LOGOS, type CrossChainServiceType } from './providerLogos';

/** A provider row ready for display — range/fee already formatted. */
export interface SwapProviderRow {
  serviceType: ServiceType;
  name: string;
  range: string;
  fee: string;
}

export interface SwapProviderSheetProps {
  visible: boolean;
  onClose: () => void;
  options: SwapProviderRow[];
  selectedServiceType?: ServiceType;
  onSelect: (serviceType: ServiceType) => void;
}

const SwapProviderRowItem: React.FC<{
  option: SwapProviderRow;
  selected: boolean;
  onPress: () => void;
}> = ({ option, selected, onPress }) => {
  const { theme } = useAquaTheme();
  const ProviderLogo = SWAP_PROVIDER_LOGOS[option.serviceType as CrossChainServiceType];

  return (
    <TouchableOpacity style={styles.row} activeOpacity={0.7} onPress={onPress}>
      <View
        style={[
          styles.rowInner,
          {
            backgroundColor: selected ? theme.colors.surfaceSelected : 'transparent',
            borderColor: selected ? theme.colors.surfaceBorderSelected : 'transparent',
          },
        ]}
      >
        <ProviderLogo size={36} />
        <View style={styles.rowText}>
          <AquaText.body1SemiBold
            text={option.name}
            color={theme.colors.textPrimary}
            numberOfLines={1}
          />
          {option.range ? (
            <AquaText.body2Medium
              text={option.range}
              color={theme.colors.textSecondary}
              style={styles.rowRange}
              numberOfLines={2}
            />
          ) : null}
        </View>
        {option.fee ? (
          <AquaText.body2Medium text={option.fee} color={theme.colors.textSecondary} />
        ) : null}
      </View>
    </TouchableOpacity>
  );
};

export const SwapProviderSheet: React.FC<SwapProviderSheetProps> = ({
  visible,
  onClose,
  options,
  selectedServiceType,
  onSelect,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();

  return (
    <AquaBottomSheet
      visible={visible}
      onClose={onClose}
      title={t('swapProvider')}
      subtitle={t('swapProviderHelperText')}
    >
      <View style={styles.content}>
        {/* Rows render as one continuous list (no inter-row gap), not separate cards. */}
        <View style={[styles.list, { backgroundColor: theme.colors.surfacePrimary }]}>
          {options.map(option => (
            <SwapProviderRowItem
              key={option.serviceType}
              option={option}
              selected={option.serviceType === selectedServiceType}
              onPress={() => {
                onSelect(option.serviceType);
                onClose();
              }}
            />
          ))}
        </View>
      </View>
    </AquaBottomSheet>
  );
};

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: spacing.m1,
  },
  list: {
    borderRadius: spacing.s,
    overflow: 'hidden',
  },
  row: {
    padding: spacing.xs,
  },
  rowInner: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 64,
    paddingHorizontal: spacing.m1,
    paddingVertical: spacing.s,
    borderRadius: spacing.xs,
    borderWidth: spacing.xxxs,
  },
  rowText: {
    flex: 1,
    marginLeft: spacing.m1,
  },
  rowRange: {
    marginTop: spacing.xs,
  },
});
