import type { FC } from 'react';
import { AquaIcon } from '../Icon';
import { ServiceType } from '../../services/swap/types';

export type CrossChainServiceType = ServiceType.CHANGELLY | ServiceType.SIDESHIFT;

export const SWAP_PROVIDER_LOGOS: Record<CrossChainServiceType, FC<{ size?: number }>> = {
  [ServiceType.CHANGELLY]: AquaIcon.changelly,
  [ServiceType.SIDESHIFT]: AquaIcon.sideShift,
};
