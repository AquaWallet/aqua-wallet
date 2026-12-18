import type { ParseKeys } from 'i18next';
import { Asset, AssetId } from '../../services';

export type CtaArtworkVariant =
  | 'btcDots'
  | 'btcArrows'
  | 'btcSaylor'
  | 'lbtcAbout'
  | 'lbtcLightning'
  | 'lbtcAskFriend'
  | 'lbtcSwap'
  | 'usdtAbout'
  | 'usdtAskFriend'
  | 'usdtSwap'
  | 'depixAbout'
  | 'depixAskFriend'
  | 'depixSwap';

// Mapped to navigation by the screen, so config stays nav-free.
export type CtaActionType =
  | 'buyBitcoin'
  | 'shareAddress'
  | 'receiveLbtc'
  | 'shareLightningInvoice'
  | 'shareLnAddress'
  | 'swapBtcToLbtc'
  | 'receiveUsdt'
  | 'shareUsdtAddress'
  | 'swapUsdt'
  | 'receiveDepix'
  | 'shareDepixAddress'
  | 'swapDepix';

type CtaVisibility = 'lnAddressEnabled' | 'nativeBuysAvailable';

export interface CtaVisibilityConditions {
  isLnAddressEnabled: boolean;
  hasNativeBuysProvider: boolean;
}

export interface EmptyBalanceCtaCardConfig {
  id: string;
  titleKey: ParseKeys;
  descriptionKey: ParseKeys;
  buttonLabelKey: ParseKeys;
  artworkVariant: CtaArtworkVariant;
  action: CtaActionType;
  visibility?: CtaVisibility;
}

const BTC_EMPTY_BALANCE_CTAS: EmptyBalanceCtaCardConfig[] = [
  {
    id: 'btc-about',
    titleKey: 'btcEmptyCtaTitleBtc',
    descriptionKey: 'btcEmptyCtaAboutDescription',
    buttonLabelKey: 'btcEmptyCtaBuyButton',
    artworkVariant: 'btcDots',
    action: 'buyBitcoin',
    visibility: 'nativeBuysAvailable',
  },
  {
    id: 'btc-ask',
    titleKey: 'btcEmptyCtaAskTitle',
    descriptionKey: 'btcEmptyCtaAskDescription',
    buttonLabelKey: 'btcEmptyCtaShareButton',
    artworkVariant: 'btcArrows',
    action: 'shareAddress',
  },
  {
    id: 'btc-saylor',
    titleKey: 'btcEmptyCtaTitleBtc',
    descriptionKey: 'btcEmptyCtaSaylorDescription',
    buttonLabelKey: 'btcEmptyCtaBuyButton',
    artworkVariant: 'btcSaylor',
    action: 'buyBitcoin',
    visibility: 'nativeBuysAvailable',
  },
];

const LBTC_EMPTY_BALANCE_CTAS: EmptyBalanceCtaCardConfig[] = [
  {
    id: 'lbtc-about',
    titleKey: 'lbtcEmptyCtaAboutTitle',
    descriptionKey: 'lbtcEmptyCtaAboutDescription',
    buttonLabelKey: 'lbtcEmptyCtaReceiveButton',
    artworkVariant: 'lbtcAbout',
    action: 'receiveLbtc',
  },
  {
    id: 'lbtc-lightning',
    titleKey: 'lbtcEmptyCtaLightningTitle',
    descriptionKey: 'lbtcEmptyCtaLightningDescription',
    buttonLabelKey: 'lbtcEmptyCtaLightningButton',
    artworkVariant: 'lbtcLightning',
    action: 'shareLightningInvoice',
  },
  {
    id: 'lbtc-ask',
    titleKey: 'lbtcEmptyCtaAskFriendTitle',
    descriptionKey: 'lbtcEmptyCtaAskFriendDescription',
    buttonLabelKey: 'lbtcEmptyCtaAskFriendButton',
    artworkVariant: 'lbtcAskFriend',
    action: 'shareLnAddress',
    visibility: 'lnAddressEnabled',
  },
  {
    id: 'lbtc-swap',
    titleKey: 'lbtcEmptyCtaSwapTitle',
    descriptionKey: 'lbtcEmptyCtaSwapDescription',
    buttonLabelKey: 'lbtcEmptyCtaSwapButton',
    artworkVariant: 'lbtcSwap',
    action: 'swapBtcToLbtc',
  },
];

// Fixed order, no conditional visibility (all three always shown → 3 dots).
const USDT_EMPTY_BALANCE_CTAS: EmptyBalanceCtaCardConfig[] = [
  {
    id: 'usdt-about',
    titleKey: 'usdtEmptyCtaAboutTitle',
    descriptionKey: 'usdtEmptyCtaAboutDescription',
    buttonLabelKey: 'usdtEmptyCtaReceiveButton',
    artworkVariant: 'usdtAbout',
    action: 'receiveUsdt',
  },
  {
    id: 'usdt-ask',
    titleKey: 'usdtEmptyCtaAskFriendTitle',
    descriptionKey: 'usdtEmptyCtaAskFriendDescription',
    buttonLabelKey: 'usdtEmptyCtaShareButton',
    artworkVariant: 'usdtAskFriend',
    action: 'shareUsdtAddress',
  },
  {
    id: 'usdt-swap',
    titleKey: 'usdtEmptyCtaSwapTitle',
    descriptionKey: 'usdtEmptyCtaSwapDescription',
    buttonLabelKey: 'usdtEmptyCtaSwapButton',
    artworkVariant: 'usdtSwap',
    action: 'swapUsdt',
  },
];

const DEPIX_EMPTY_BALANCE_CTAS: EmptyBalanceCtaCardConfig[] = [
  {
    id: 'depix-about',
    titleKey: 'depixEmptyCtaAboutTitle',
    descriptionKey: 'depixEmptyCtaAboutDescription',
    buttonLabelKey: 'depixEmptyCtaReceiveButton',
    artworkVariant: 'depixAbout',
    action: 'receiveDepix',
  },
  {
    id: 'depix-ask',
    titleKey: 'depixEmptyCtaAskFriendTitle',
    descriptionKey: 'depixEmptyCtaAskFriendDescription',
    buttonLabelKey: 'depixEmptyCtaShareButton',
    artworkVariant: 'depixAskFriend',
    action: 'shareDepixAddress',
  },
  {
    id: 'depix-swap',
    titleKey: 'depixEmptyCtaSwapTitle',
    descriptionKey: 'depixEmptyCtaSwapDescription',
    buttonLabelKey: 'depixEmptyCtaSwapButton',
    artworkVariant: 'depixSwap',
    action: 'swapDepix',
  },
];

export function isCtaVisible(
  config: EmptyBalanceCtaCardConfig,
  conditions: CtaVisibilityConditions,
): boolean {
  switch (config.visibility) {
    case 'lnAddressEnabled':
      return conditions.isLnAddressEnabled;
    case 'nativeBuysAvailable':
      return conditions.hasNativeBuysProvider;
    default:
      return true;
  }
}

export function getEmptyBalanceCtas(asset: Asset): EmptyBalanceCtaCardConfig[] | null {
  if (asset.isBTC()) {
    return BTC_EMPTY_BALANCE_CTAS;
  }
  if (asset.isLBTC()) {
    return LBTC_EMPTY_BALANCE_CTAS;
  }
  if (asset.isUsdtLiquid()) {
    return USDT_EMPTY_BALANCE_CTAS;
  }
  if (asset.id === AssetId.DEPIX) {
    return DEPIX_EMPTY_BALANCE_CTAS;
  }
  return null;
}
