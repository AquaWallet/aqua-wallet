import React, { useState } from 'react';
import { View, Image, StyleSheet, ViewStyle } from 'react-native';
import { AssetId, Asset } from '../../services';

import BitcoinIcon from '../../../assets/icons/currency/bitcoin.svg';
import LiquidBitcoinIcon from '../../../assets/icons/currency/liquid_bitcoin.svg';
import LightningBtcIcon from '../../../assets/icons/currency/lightning_btc.svg';
import { LightningBtcCompositeIcon } from './LightningBtcCompositeIcon';
import UsdtLiquidIcon from '../../../assets/icons/currency/usdt_liquid.svg';
import UsdtEthereumIcon from '../../../assets/icons/currency/usdt_ethereum.svg';
import UsdtTronIcon from '../../../assets/icons/currency/usdt_tron.svg';
import UsdtBinanceIcon from '../../../assets/icons/currency/usdt_binance.svg';
import UsdtSolanaIcon from '../../../assets/icons/currency/usdt_solana.svg';
import UsdtPolygonIcon from '../../../assets/icons/currency/usdt_polygon.svg';
import UsdtTonIcon from '../../../assets/icons/currency/usdt_ton.svg';
import UsdtTetherIcon from '../../../assets/icons/currency/usdt_tether.svg';
import DepixIcon from '../../../assets/icons/currency/depix.svg';
import EurxIcon from '../../../assets/icons/currency/eurx.svg';
import MexasIcon from '../../../assets/icons/currency/mexas.svg';
import AssetUnknownIcon from '../../../assets/icons/currency/asset_unknown.svg';

// Mono versions (single color, uses currentColor)
import BitcoinMonoIcon from '../../../assets/icons/currency/mono/bitcoin.svg';
import LiquidBitcoinMonoIcon from '../../../assets/icons/currency/mono/liquid_bitcoin.svg';
import LightningBtcMonoIcon from '../../../assets/icons/currency/mono/lightning_btc.svg';
import UsdtLiquidMonoIcon from '../../../assets/icons/currency/mono/usdt_liquid.svg';
import UsdtTetherMonoIcon from '../../../assets/icons/currency/mono/usdt_tether.svg';

const DEFAULT_SIZE = 40;

export type IconVariant = 'default' | 'composite';

export interface AquaAssetIconProps {
  asset?: Asset;
  url?: string;
  size?: number;
  style?: ViewStyle;
  /** Uses the mono version of the icon */
  color?: string;
  variant?: IconVariant;
}

type SvgIcon = React.FC<{ width: number; height: number; color?: string }>;

const MONO_ICONS: Record<string, SvgIcon> = {
  [AssetId.BTC]: BitcoinMonoIcon,
  [AssetId.LBTC]: LiquidBitcoinMonoIcon,
  [AssetId.LIGHTNING]: LightningBtcMonoIcon,
  [AssetId.USDT_LIQUID]: UsdtLiquidMonoIcon,
  [AssetId.USDT_TETHER]: UsdtTetherMonoIcon,
  [AssetId.USDT_ETH]: UsdtTetherMonoIcon,
  [AssetId.USDT_TRX]: UsdtTetherMonoIcon,
  [AssetId.USDT_BEP]: UsdtTetherMonoIcon,
  [AssetId.USDT_SOL]: UsdtTetherMonoIcon,
  [AssetId.USDT_POL]: UsdtTetherMonoIcon,
  [AssetId.USDT_TON]: UsdtTetherMonoIcon,
};

const ICONS: Record<string, SvgIcon> = {
  [AssetId.BTC]: BitcoinIcon,
  [AssetId.LBTC]: LiquidBitcoinIcon,
  [AssetId.LIGHTNING]: LightningBtcIcon,
  [AssetId.USDT_LIQUID]: UsdtLiquidIcon,
  [AssetId.USDT_TETHER]: UsdtTetherIcon,
  [AssetId.USDT_ETH]: UsdtEthereumIcon,
  [AssetId.USDT_TRX]: UsdtTronIcon,
  [AssetId.USDT_BEP]: UsdtBinanceIcon,
  [AssetId.USDT_SOL]: UsdtSolanaIcon,
  [AssetId.USDT_POL]: UsdtPolygonIcon,
  [AssetId.USDT_TON]: UsdtTonIcon,
  [AssetId.DEPIX]: DepixIcon,
  [AssetId.EURX]: EurxIcon,
  [AssetId.MEXAS]: MexasIcon,
};

export const AquaAssetIcon: React.FC<AquaAssetIconProps> = ({
  asset,
  url,
  size = DEFAULT_SIZE,
  style,
  color,
  variant = 'default',
}) => {
  const [imageError, setImageError] = useState(false);

  // 1. Try local SVG icon first
  if (asset) {
    if (color) {
      const MonoIcon = MONO_ICONS[asset.id];
      if (MonoIcon) {
        return (
          <View style={[styles.container, style]}>
            <MonoIcon width={size} height={size} color={color} />
          </View>
        );
      }
    }

    if (variant === 'composite' && asset.id === AssetId.LIGHTNING) {
      return (
        <View style={[styles.container, style]}>
          <LightningBtcCompositeIcon size={size} />
        </View>
      );
    }

    const SvgIcon = ICONS[asset.id];
    if (SvgIcon) {
      return (
        <View style={[styles.container, style]}>
          <SvgIcon width={size} height={size} />
        </View>
      );
    }
  }

  // 2. Fall back to remote URL if local not available
  if (url && !imageError) {
    return (
      <View style={[styles.container, style]}>
        <Image
          source={{ uri: url }}
          style={{ width: size, height: size, borderRadius: size / 2 }}
          onError={() => setImageError(true)}
          resizeMode="cover"
        />
      </View>
    );
  }

  // 3. Final fallback: unknown asset icon
  return (
    <View style={[styles.container, style]}>
      <AssetUnknownIcon width={size} height={size} />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    justifyContent: 'center',
    alignItems: 'center',
  },
});
