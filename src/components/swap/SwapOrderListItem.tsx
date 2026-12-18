import React, { useState, useEffect } from 'react';
import { View, StyleSheet, TouchableOpacity } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { useDirectionStyle } from '../../theme/rtl';
import { AquaText } from '../Text/AquaText';
import { AquaIcon } from '../Icon';
import type { SwapOrder } from '../../services/database/models/SwapOrder';
import { SwapType } from '../../services/swap/types';
import {
  getStatusLabel,
  getStatusColor,
  getOrderProviderName,
  getSwapTypeLabel,
  truncateOrderId,
} from '../../services/swap/swapOrderUtils';
import { Asset, AssetId, type useUtils } from '../../services';

export interface SwapOrderListItemProps {
  order: SwapOrder;
  onPress: (order: SwapOrder) => void;
  units: ReturnType<typeof useUtils>['units'];
  date: ReturnType<typeof useUtils>['date'];
}

const TIME_UPDATE_INTERVAL_MS = 60_000;

export const SwapOrderListItem: React.FC<SwapOrderListItemProps> = React.memo(
  ({ order, onPress, units, date }) => {
    const { theme } = useAquaTheme();

    // Tick state to force re-render of time display every minute
    const [, setTick] = useState(0);

    useEffect(() => {
      const interval = setInterval(() => {
        setTick(t => t + 1);
      }, TIME_UPDATE_INTERVAL_MS);

      return () => clearInterval(interval);
    }, []);

    const statusLabel = getStatusLabel(order.status);
    const statusColor = getStatusColor(order.status, theme.colors);
    const serviceDisplayName = getOrderProviderName(order);
    const swapTypeLabel = getSwapTypeLabel(order.swapType);
    const timeAgo = date.timeAgo(order.createdAt.getTime());
    const truncatedId = truncateOrderId(order.orderId);

    return (
      <TouchableOpacity
        onPress={() => onPress(order)}
        activeOpacity={0.7}
        style={[
          styles.container,
          useDirectionStyle(),
          { backgroundColor: theme.colors.surfacePrimary },
        ]}
      >
        <View style={styles.content}>
          <View style={styles.headerRow}>
            <View style={styles.titleContainer}>
              <AquaText.body1SemiBold
                text={truncatedId}
                style={{ color: theme.colors.textPrimary }}
                numberOfLines={1}
              />
            </View>
            <AquaText.caption1 text={timeAgo} style={{ color: theme.colors.textTertiary }} />
          </View>

          {/* Service and swap type row */}
          <View>
            <AquaText.body2
              text={
                order.swapType === SwapType.ATOMIC_SWAP
                  ? serviceDisplayName
                  : `${serviceDisplayName} - ${swapTypeLabel}`
              }
              style={{ color: theme.colors.textSecondary }}
            />
          </View>

          <View style={styles.footerRow}>
            <AquaText.body2Medium
              text={`${units.getAssetUnitLabel(
                Asset.fromId(order.fromAsset as AssetId),
              )} → ${units.getAssetUnitLabel(Asset.fromId(order.toAsset as AssetId))}`}
              style={{ color: theme.colors.textSecondary }}
            />
            <View style={styles.statusContainer}>
              <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
              <AquaText.caption1 text={statusLabel} style={{ color: statusColor }} />
            </View>
          </View>
        </View>

        <AquaIcon.chevronForward size={18} color={theme.colors.textTertiary} />
      </TouchableOpacity>
    );
  },
);

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 8,
    marginBottom: 8,
  },
  content: {
    flex: 1,
    marginEnd: 8,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  titleContainer: {
    flex: 1,
    marginEnd: 8,
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  statusContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
});
