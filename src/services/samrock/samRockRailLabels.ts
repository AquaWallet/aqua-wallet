import type { ParseKeys } from 'i18next';
import type { SamRockRail } from './samRockLink';

export const SAMROCK_RAIL_LABEL_KEYS: Record<SamRockRail, ParseKeys> = {
  btc: 'samRockRailBitcoin',
  lbtc: 'samRockRailLiquid',
  btcln: 'samRockRailLightning',
};
