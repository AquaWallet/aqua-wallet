import React from 'react';
import { Asset, AssetId } from '../../../services';
import { AquaPrimitiveColors } from '../../../theme/colors';
import { AquaIcon } from '../../Icon/AquaIcon';
import { AquaAssetIcon } from '../../Icon/AquaAssetIcon';
import { SwapIconsAnimation, SWAP_ICON_SIZE } from './SwapIconsAnimation';

const DEPIX = Asset.fromId(AssetId.DEPIX);
const LBTC = Asset.fromId(AssetId.LBTC);

export const DepixSwapAnimation: React.FC<{ isActive: boolean }> = ({ isActive }) => (
  <SwapIconsAnimation
    isActive={isActive}
    left={<AquaAssetIcon asset={DEPIX} size={SWAP_ICON_SIZE} />}
    right={<AquaAssetIcon asset={LBTC} size={SWAP_ICON_SIZE} />}
    arrows={<AquaIcon.swapArrowsCurved size={24} color={AquaPrimitiveColors.white} />}
  />
);
