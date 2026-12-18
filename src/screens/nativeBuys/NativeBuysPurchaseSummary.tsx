import React, { useState } from 'react';
import { AquaListItem, AquaSkeleton, AquaIcon } from '../../components';
import { useAquaTheme } from '../../theme/theme';
import {
  useUtils,
  useTranslation,
  formatPaymentMethodLabel,
  getProviderName,
  isNoQuote,
} from '../../services';
import { Asset, AssetId } from '../../services/wallet/types';
import type { CurrencyCode } from '../../services/utils/types';
import type { NativeBuysQuote } from '../../services/nativeBuys/types';
import { NativeBuysPaymentMethodSheet } from './NativeBuysPaymentMethodSheet';

const btcAsset = Asset.fromId(AssetId.BTC);

export interface NativeBuysPurchaseSummaryProps {
  fiatCurrency: CurrencyCode | null;
  fiatAmount: number;
  payoutAmount: number | null;
  isLoadingQuote: boolean;
  selectedQuote: NativeBuysQuote | null;
  provider?: string | null;
  paymentMethod?: string | null;
  onPaymentMethodChange?: (method: string) => void;
}

export const NativeBuysPurchaseSummary: React.FC<NativeBuysPurchaseSummaryProps> = ({
  fiatCurrency,
  fiatAmount,
  payoutAmount,
  isLoadingQuote,
  selectedQuote,
  provider,
  paymentMethod,
  onPaymentMethodChange,
}) => {
  const { theme } = useAquaTheme();
  const { format } = useUtils();
  const { t } = useTranslation();
  const [isSheetOpen, setIsSheetOpen] = useState(false);

  const fiatAmountStr = fiatCurrency ? format.fiat(fiatAmount, fiatCurrency) : '';
  const availableMethods = selectedQuote?.methods ?? [];
  const resolvedPaymentMethod = paymentMethod ?? availableMethods[0]?.type ?? null;
  const paymentMethodLabel =
    resolvedPaymentMethod !== null ? formatPaymentMethodLabel(resolvedPaymentMethod, t) : '-';
  const canSelectPaymentMethod = availableMethods.length > 1 && onPaymentMethodChange !== undefined;
  const hasNoQuote = selectedQuote != null && isNoQuote(selectedQuote);
  const providerLabel = provider != null ? getProviderName(provider) : null;

  return (
    <>
      {hasNoQuote ? (
        <AquaListItem title={t('nativeBuysYouGet')} titleTrailing="-" />
      ) : isLoadingQuote || payoutAmount === null ? (
        <AquaSkeleton.Box width="100%" height={48} borderRadius={4} />
      ) : (
        <AquaListItem
          title={t('nativeBuysYouGet')}
          titleTrailing={format.crypto(payoutAmount, btcAsset, undefined, { withTicker: true })}
        />
      )}
      <AquaListItem title={t('nativeBuysYouPay')} titleTrailing={fiatAmountStr} />
      {providerLabel != null && (
        <AquaListItem title={t('provider')} titleTrailing={providerLabel} />
      )}
      <AquaListItem
        title={t('nativeBuysPaymentMethod')}
        titleTrailing={paymentMethodLabel}
        onTap={canSelectPaymentMethod ? () => setIsSheetOpen(true) : undefined}
        iconTrailing={
          canSelectPaymentMethod ? (
            <AquaIcon.chevronDown size={18} color={theme.colors.textSecondary} />
          ) : undefined
        }
      />

      {canSelectPaymentMethod && (
        <NativeBuysPaymentMethodSheet
          visible={isSheetOpen}
          onClose={() => setIsSheetOpen(false)}
          methods={availableMethods}
          selectedMethod={resolvedPaymentMethod}
          onSelect={onPaymentMethodChange}
        />
      )}
    </>
  );
};
