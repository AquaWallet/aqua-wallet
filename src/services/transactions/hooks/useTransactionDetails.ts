/**
 * Single derivation point for the display state (title, status text/color, formatted date,
 * explorer/provider URLs, icon asset+variant) shared by the send/receive/swap/redeposit
 * transaction-detail screens, so per-type branching (fee-asset title, Lightning-swap composite
 * icon) lives here once instead of in each screen.
 */
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useAquaTheme } from '../../../theme/theme';
import { logger } from '../../../utils/logger';
import { TransactionType, type Transaction } from '../types';
import { getStatusColor, getTransactionTitle } from '../transactionUtils';
import { formatValueAtTime } from '../displayUtils';
import { useUtils } from '../../utils/useUtils';
import { useApp } from '../../useApp';
import { useWalletSettings } from '../../settings/hooks/useWalletSettings';
import { blockExplorerTxUrl, resolveBlockExplorer } from '../../settings/types';
import { useLiveTransaction } from './useLiveTransaction';
import { getProviderOrderUrl } from '../../swap/swapOrderUtils';
import { useLaunchUrl } from '../../../hooks/useLaunchUrl';
import { getServiceSupportUrl } from '../../../config/urls';
import Clipboard from '@react-native-clipboard/clipboard';
import { Asset, AssetId } from '../../wallet/types';

const LOG_TAG = 'TransactionDetails';

export interface UseTransactionDetailsOptions {
  transaction: Transaction;
  /** True only when reached via the send-flow receipt — see useLiveTransaction. */
  isReceipt?: boolean;
  /** Always true for Receive, Redeposit. */
  alwaysSuccess?: boolean;
  customPendingStatus?: string;
  /** Toast callback, injected by the screen — keeps this hook free of UI (component) deps */
  showToast: (message: string) => void;
}

export interface TransactionDetailsState {
  transaction: Transaction;
  isPending: boolean;
  /** Peg-in: BTC → L-BTC. */
  isPegIn: boolean;
  title: string;
  displayStatusText: string;
  statusColor: string;
  formattedDate: string;
  /** Unsigned: a valuation, not a delta. Undefined for a failed transaction. */
  valueAtTimeFiat?: string;
  /** Resolves Lightning/swap icon overrides. */
  iconAsset: Asset;
  /** 'composite' for Lightning swaps. */
  iconVariant: 'composite' | undefined;
  /** The transaction's other leg is Lightning — a Boltz submarine or reverse swap. */
  isLightning: boolean;
  handleCopyTxId: () => void;
  handleViewInExplorer: () => void;
  /** Liquid only. */
  handleViewUnblindedTx: () => void;
  /** SideShift / Changelly only. */
  handleViewProviderOrder: () => void;
  /** False for providers with no order-tracking page (Boltz, SideSwap) — don't offer the link. */
  hasProviderOrderUrl: boolean;
  supportUrl: string | null;
  handleContactSupport: () => void;
  copyToClipboard: (text: string, logLabel: string) => void;
}

export function useTransactionDetails(
  options: UseTransactionDetailsOptions,
): TransactionDetailsState {
  const {
    transaction: transactionProp,
    isReceipt = false,
    alwaysSuccess = false,
    customPendingStatus,
    showToast,
  } = options;

  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const { date } = useUtils();
  const { currentWallet } = useApp();
  const { blockExplorer } = useWalletSettings(currentWallet!.id);
  const {
    transaction,
    statusText,
    isPending: isConfirmationPending,
  } = useLiveTransaction(transactionProp, isReceipt);

  const explorer = resolveBlockExplorer(blockExplorer);

  const isPending = transaction.isFailed ? false : isConfirmationPending;
  const isPegIn =
    transaction.type === TransactionType.PEG && (transaction.fromAssetTicker || 'BTC') === 'BTC';
  // Fee transactions show "<asset> Fee" (e.g. "USDt Fee"); everything else uses the generic title.
  const title =
    transaction.type === TransactionType.FEE && transaction.feeForAsset
      ? t('assetTxFeeLabel', { asset: transaction.feeForAsset.ticker })
      : getTransactionTitle(t, transaction.type, isPending, {
          isTopUp: transaction.isTopUp,
          isChipSweep: transaction.isChipSweep,
          dcFundedAddress: transaction.dcFundedAddress,
          isRefund: transaction.isRefund,
        });
  const displayStatusText = transaction.isFailed
    ? t('failed')
    : isPending && customPendingStatus
    ? customPendingStatus
    : statusText;
  const statusColor = getStatusColor({ ...transaction, isPending }, theme, alwaysSuccess);
  const formattedDate = date.transaction(transaction.timestamp);
  const valueAtTimeFiat = transaction.isFailed ? undefined : formatValueAtTime(transaction);

  const copyToClipboard = useCallback(
    (text: string, logLabel: string) => {
      Clipboard.setString(text);
      showToast(t('copiedToClipboard'));
      logger.log(LOG_TAG, `Copied ${logLabel}`);
    },
    [showToast],
  );

  const handleCopyTxId = useCallback(() => {
    copyToClipboard(transaction.id, 'TX ID');
  }, [transaction.id, copyToClipboard]);

  const explorerUrl = blockExplorerTxUrl(
    blockExplorer,
    transaction.id,
    transaction.asset.isBitcoinNetwork() ? 'bitcoin' : 'liquid',
  );
  const handleViewInExplorer = useLaunchUrl(explorerUrl);

  const providerOrderUrl =
    transaction.serviceType && transaction.orderId
      ? getProviderOrderUrl(transaction.serviceType, transaction.orderId)
      : null;
  const handleViewProviderOrder = useLaunchUrl(providerOrderUrl);

  const supportUrl = transaction.serviceType
    ? getServiceSupportUrl(transaction.serviceType, transaction.orderId || '')
    : null;
  const handleContactSupport = useLaunchUrl(supportUrl);

  const unblindedUrl = transaction.blindingUrl
    ? `${explorer.liquidUrl}${transaction.blindingUrl}`
    : null;
  const handleViewUnblindedTx = useLaunchUrl(unblindedUrl);

  const swapIconAsset = transaction.swapIconAsset;
  const isLightningSwap = swapIconAsset?.isLightning() ?? false;
  const iconAsset: Asset = isLightningSwap
    ? Asset.fromId(AssetId.LIGHTNING)
    : swapIconAsset ?? transaction.asset;
  const iconVariant: 'composite' | undefined = isLightningSwap ? 'composite' : undefined;

  return {
    transaction,
    isPending,
    isPegIn,
    title,
    displayStatusText,
    statusColor,
    formattedDate,
    valueAtTimeFiat,
    iconAsset,
    iconVariant,
    isLightning: isLightningSwap,
    handleCopyTxId,
    handleViewInExplorer,
    handleViewUnblindedTx,
    handleViewProviderOrder,
    hasProviderOrderUrl: providerOrderUrl !== null,
    supportUrl,
    handleContactSupport,
    copyToClipboard,
  };
}
