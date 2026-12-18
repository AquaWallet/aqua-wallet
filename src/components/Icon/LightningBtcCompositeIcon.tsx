import React from 'react';
import { View, StyleSheet } from 'react-native';
import LiquidBitcoinIcon from '../../../assets/icons/currency/liquid_bitcoin.svg';
import LightningBtcIcon from '../../../assets/icons/currency/lightning_btc.svg';

interface LightningBtcCompositeIconProps {
  size?: number;
}

export const LightningBtcCompositeIcon: React.FC<LightningBtcCompositeIconProps> = ({
  size = 40,
}) => {
  const badgeSize = size * 0.5;

  return (
    <View style={{ width: size, height: size }}>
      <LiquidBitcoinIcon width={size} height={size} />
      <View style={styles.badge}>
        <LightningBtcIcon width={badgeSize} height={badgeSize} />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    position: 'absolute',
    right: 0,
    bottom: 0,
  },
});
