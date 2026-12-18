import React, { useEffect, useState } from 'react';
import { View, StyleSheet, TouchableOpacity } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';
import { useDirectionStyle } from '../../theme/rtl';
import { useTranslation } from '../../services';
import { ServiceType } from '../../services/swap/types';
import { AquaCard } from '../Card/AquaCard';
import { AquaText } from '../Text/AquaText';
import { AquaIcon } from '../Icon';
import { AquaSkeleton } from '../AquaSkeleton';
import { SwapProviderSheet, type SwapProviderRow } from '../swap/SwapProviderSheet';

const COLLAPSED_PROVIDER_ROW_HEIGHT = 51;

export interface SwapProviderSelectorProps {
  options: SwapProviderRow[];
  selectedServiceType?: ServiceType;
  isLoading: boolean;
  onSelect: (serviceType: ServiceType) => void;
}

export const SwapProviderSelector: React.FC<SwapProviderSelectorProps> = ({
  options,
  selectedServiceType,
  isLoading,
  onSelect,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const rtlStyle = useDirectionStyle();
  const [isSheetOpen, setIsSheetOpen] = useState(false);

  const selectedRow = options.find(o => o.serviceType === selectedServiceType);
  const canSwitch = options.length > 1;

  // The sheet can only be opened while switching is possible.
  useEffect(() => {
    if (!canSwitch) {
      setIsSheetOpen(false);
    }
  }, [canSwitch]);

  // Nothing selected and nothing loading → render nothing (caller shows the
  // error/disabled CTA flow when providers fail).
  if (!isLoading && !selectedRow) {
    return null;
  }

  return (
    <>
      <AquaCard.surface borderRadius={spacing.s} style={styles.panel}>
        {selectedRow ? (
          <TouchableOpacity
            style={[styles.row, rtlStyle]}
            activeOpacity={0.7}
            disabled={!canSwitch}
            onPress={canSwitch ? () => setIsSheetOpen(true) : undefined}
          >
            <AquaText.body1SemiBold
              text={selectedRow.name}
              color={theme.colors.textPrimary}
              style={styles.name}
              numberOfLines={1}
            />
            {selectedRow.fee ? (
              <AquaText.body2Medium text={selectedRow.fee} color={theme.colors.textSecondary} />
            ) : null}
            {canSwitch && (
              <View style={styles.chevron}>
                <AquaIcon.chevronForward size={18} color={theme.colors.textSecondary} />
              </View>
            )}
          </TouchableOpacity>
        ) : (
          <View style={[styles.row, rtlStyle]}>
            <AquaText.body2Medium text={t('swapProvider')} color={theme.colors.textSecondary} />
            <View style={styles.fill} />
            <AquaSkeleton.Box width={80} height={16} borderRadius={spacing.xs} />
          </View>
        )}
      </AquaCard.surface>

      <SwapProviderSheet
        visible={isSheetOpen && canSwitch}
        onClose={() => setIsSheetOpen(false)}
        options={options}
        selectedServiceType={selectedServiceType}
        onSelect={onSelect}
      />
    </>
  );
};

const styles = StyleSheet.create({
  panel: {
    marginBottom: spacing.m1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    height: COLLAPSED_PROVIDER_ROW_HEIGHT,
    paddingHorizontal: spacing.m1,
  },
  name: {
    flex: 1,
  },
  fill: {
    flex: 1,
  },
  chevron: {
    marginStart: spacing.xs,
  },
});
