import React from 'react';
import { View, TouchableOpacity, StyleSheet, ViewStyle } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { surfaceShadow } from '../../theme/shadow';
import { spacing } from '../../theme/spacing';
import { AquaText } from '../Text/AquaText';
import { AquaRadio } from '../Controls/Radio';
import { AquaSkeleton } from '../AquaSkeleton/AquaSkeleton';

const TILE_BORDER_RADIUS = 8;
const TILE_BORDER_WIDTH = 2;

interface FeeTileBaseProps {
  title: string;
  isSelected?: boolean;
  isEnabled?: boolean;
  onTap?: () => void;
  style?: ViewStyle;
}

export interface LiquidFeeTileProps extends FeeTileBaseProps {
  amountCrypto: string;
  amountFiat?: string;
  isLoading?: boolean;
  icon?: React.ReactNode;
  size?: number;
}

export type BitcoinFeeTileProps = FeeTileBaseProps &
  (
    | {
        time?: string;
        rate: string;
        amountCrypto: string;
        amountFiat?: string;
        actionLabel?: never;
      }
    /** A tile that opens a picker instead of being selected: no radio, no amounts. */
    | { actionLabel: string; time?: never; rate?: never; amountCrypto?: never; amountFiat?: never }
  );

const FeeTileFrame: React.FC<
  Omit<FeeTileBaseProps, 'title'> & { width: number; height: number; children: React.ReactNode }
> = ({ isSelected = false, isEnabled = true, onTap, style, width, height, children }) => {
  const { theme } = useAquaTheme();

  return (
    <TouchableOpacity
      onPress={isEnabled ? onTap : undefined}
      disabled={!isEnabled}
      activeOpacity={0.7}
      style={[
        styles.container,
        {
          width,
          height,
          backgroundColor: theme.colors.surfacePrimary,
          // Always 2px border, color changes based on selection
          borderWidth: TILE_BORDER_WIDTH,
          borderColor: isSelected ? theme.colors.surfaceBorderSelected : 'transparent',
          opacity: isEnabled ? 1 : 0.5,
        },
        style,
      ]}
    >
      <View
        style={[styles.content, isSelected && { backgroundColor: theme.colors.surfaceSelected }]}
      >
        {children}
      </View>
    </TouchableOpacity>
  );
};

const LiquidFeeTile: React.FC<LiquidFeeTileProps> = ({
  title,
  amountCrypto,
  amountFiat,
  isLoading,
  icon,
  size = 164,
  ...frame
}) => {
  const { theme } = useAquaTheme();
  const isSelected = frame.isSelected ?? false;
  const secondaryColor = isSelected ? theme.colors.accentBrand : theme.colors.textSecondary;

  return (
    <FeeTileFrame {...frame} width={size} height={size}>
      <View style={styles.liquidHeaderRow}>
        <View style={styles.liquidTitleRow}>
          {icon && (
            <>
              {icon}
              <View style={styles.iconSpacer} />
            </>
          )}
          <AquaText.body2Medium
            text={title}
            style={{ color: secondaryColor, flex: 1 }}
            numberOfLines={1}
          />
        </View>
        <AquaRadio isSelected={isSelected} size="small" />
      </View>

      <View style={styles.spacer} />

      <View style={styles.amountsContainer}>
        {isLoading ? (
          <AquaSkeleton.Text width={72} />
        ) : (
          <AquaText.caption1SemiBold text={amountCrypto} style={{ color: secondaryColor }} />
        )}
        {amountFiat && (
          <AquaText.caption1Medium text={amountFiat} style={{ color: secondaryColor }} />
        )}
      </View>
    </FeeTileFrame>
  );
};

const BitcoinFeeTile: React.FC<BitcoinFeeTileProps> = ({
  title,
  time,
  rate,
  amountCrypto,
  amountFiat,
  actionLabel,
  ...frame
}) => {
  const { theme } = useAquaTheme();
  const isSelected = frame.isSelected ?? false;
  const secondaryColor = isSelected ? theme.colors.accentBrand : theme.colors.textSecondary;

  return (
    <FeeTileFrame {...frame} width={150} height={163.5}>
      <View style={styles.bitcoinHeaderRow}>
        <View style={styles.bitcoinTitleColumn}>
          <View style={styles.bitcoinTitleRow}>
            <AquaText.body2Medium
              text={title}
              style={{ color: secondaryColor, flex: 1 }}
              numberOfLines={1}
            />
          </View>
          {time && <AquaText.caption1Medium text={time} style={{ color: secondaryColor }} />}
        </View>
        {actionLabel === undefined && <AquaRadio isSelected={isSelected} size="small" />}
      </View>

      <View style={styles.spacer} />

      <View style={styles.amountsContainer}>
        {actionLabel !== undefined ? (
          <AquaText.body2SemiBold text={actionLabel} style={{ color: theme.colors.accentBrand }} />
        ) : (
          <>
            <AquaText.body2SemiBold
              text={rate}
              style={{ color: isSelected ? theme.colors.accentBrand : theme.colors.textPrimary }}
            />
            <AquaText.caption1SemiBold text={amountCrypto} style={{ color: secondaryColor }} />
            {amountFiat && (
              <AquaText.caption1Medium text={amountFiat} style={{ color: secondaryColor }} />
            )}
          </>
        )}
      </View>
    </FeeTileFrame>
  );
};

export const AquaFeeTile = {
  bitcoin: BitcoinFeeTile,
  liquid: LiquidFeeTile,
};

const styles = StyleSheet.create({
  container: {
    borderRadius: TILE_BORDER_RADIUS,
    ...surfaceShadow,
  },
  content: {
    flex: 1,
    borderRadius: TILE_BORDER_RADIUS - TILE_BORDER_WIDTH,
    paddingHorizontal: 16,
    paddingVertical: 24,
  },
  liquidHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  liquidTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 8,
  },
  bitcoinHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.s,
  },
  bitcoinTitleColumn: {
    flex: 1,
    rowGap: spacing.xxs,
  },
  bitcoinTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 18,
  },
  iconSpacer: {
    width: 8,
  },
  spacer: {
    flex: 1,
  },
  amountsContainer: {
    alignItems: 'flex-start',
    rowGap: spacing.xs,
  },
});
