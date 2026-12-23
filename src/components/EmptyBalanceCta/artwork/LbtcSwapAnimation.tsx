import React from 'react';
import { Asset, AssetId } from '../../../services';
import { AquaPrimitiveColors } from '../../../theme/colors';
import { AquaIcon } from '../../Icon/AquaIcon';
import { AquaAssetIcon } from '../../Icon/AquaAssetIcon';
import { SwapIconsAnimation, SWAP_ICON_SIZE } from './SwapIconsAnimation';

const BTC = Asset.fromId(AssetId.BTC);
const LBTC = Asset.fromId(AssetId.LBTC);

export const LbtcSwapAnimation: React.FC<{ isActive: boolean }> = ({ isActive }) => (
  <SwapIconsAnimation
    isActive={isActive}
    left={<AquaAssetIcon asset={BTC} size={SWAP_ICON_SIZE} />}
    right={<AquaAssetIcon asset={LBTC} size={SWAP_ICON_SIZE} />}
    arrows={<AquaIcon.swapArrowsCurved size={24} color={AquaPrimitiveColors.white} />}
  />
);
