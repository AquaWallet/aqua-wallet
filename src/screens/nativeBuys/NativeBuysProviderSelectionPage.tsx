import React, { useState } from 'react';
import { View, ScrollView, StyleSheet, Image } from 'react-native';
import { AquaButton, AquaListItem, AquaText } from '../../components';
import { useAquaTheme } from '../../theme/theme';
import {
  useUtils,
  useTranslation,
  getProviderName,
  useNativeBuysFiatAmountValidation,
} from '../../services';
import { Asset, AssetId } from '../../services/wallet/types';
import { DisplayUnit } from '../../services/utils';
import { CurrencyCode } from '../../services/utils/types';
import type { NativeBuysQuote } from '../../services/nativeBuys/types';
import { NativeBuysPurchaseSummary } from './NativeBuysPurchaseSummary';

const btcAsset = Asset.fromId(AssetId.BTC);

// e.g. "Provider" -> "P", "Some Provider" -> "SP"
function getProviderInitials(name: string): string {
  return name
    .split(' ')
    .map(word => word.charAt(0))
    .join('')
    .toUpperCase()
    .slice(0, 2);
}

interface ProviderLogoProps {
  logoUrl: string;
  initials: string;
  backgroundColor: string;
  textColor: string;
}

// Backend-served logo when available; falls back to the initials circle on a missing
// URL or a failed load (e.g. providers we don't have artwork for yet).
const ProviderLogo: React.FC<ProviderLogoProps> = ({
  logoUrl,
  initials,
  backgroundColor,
  textColor,
}) => {
  const [imageError, setImageError] = useState(false);

  if (logoUrl && !imageError) {
    return (
      <Image
        source={{ uri: logoUrl }}
        style={styles.providerIcon}
        onError={() => setImageError(true)}
        resizeMode="cover"
      />
    );
  }

  return (
    <View style={[styles.providerIcon, { backgroundColor }]}>
      <AquaText.body1SemiBold text={initials} style={{ color: textColor }} />
    </View>
  );
};

export interface NativeBuysProviderSelectionPageProps {
  fiatCurrency: CurrencyCode | null;
  fiatAmount: number;
  quotes: NativeBuysQuote[];
  payoutAmount: number | null;
  isLoadingQuote: boolean;
  selectedQuote: NativeBuysQuote | null;
  selectedPaymentMethod: string | null;
  onPaymentMethodChange: (method: string) => void;
  /** Per-provider "would block with a verification requirement" check — keyed by provider slug. */
  verificationRequiredByProvider: Record<string, boolean>;
  /** Providers that need a JAN3 session the user doesn't have — keyed by provider slug. */
  loginRequiredByProvider: Record<string, boolean>;
  onSelectQuote: (quote: NativeBuysQuote) => void;
  onContinue: () => void;
}

export const NativeBuysProviderSelectionPage: React.FC<NativeBuysProviderSelectionPageProps> = ({
  fiatCurrency,
  fiatAmount,
  quotes,
  payoutAmount,
  isLoadingQuote,
  selectedQuote,
  selectedPaymentMethod,
  onPaymentMethodChange,
  verificationRequiredByProvider,
  loginRequiredByProvider,
  onSelectQuote,
  onContinue,
}) => {
  const { theme } = useAquaTheme();
  const { format, units } = useUtils();
  const { t } = useTranslation();

  const fiatAmountStr = fiatCurrency ? format.fiat(fiatAmount, fiatCurrency) : '';

  const { isValid: amountIsValid, amountBoundMessage } = useNativeBuysFiatAmountValidation({
    amount: fiatAmount,
    fiatCurrency,
    quote: selectedQuote,
    paymentMethod: selectedPaymentMethod,
  });

  // Providers with no quote API (no finite/positive payout) render "-" —
  // quotes are already sorted best-first, so these always sort to the end.
  const providerPayouts = quotes.map(q => {
    const btcValue = parseFloat(q.payout);
    return isFinite(btcValue) && btcValue > 0
      ? units.convertToSmallestUnit(btcValue, btcAsset, DisplayUnit.BTC)
      : null;
  });

  const canBuy =
    selectedQuote !== null &&
    !isLoadingQuote &&
    amountIsValid &&
    // Providers with no methods don't require a payment-method pick.
    (selectedQuote.methods.length === 0 || selectedPaymentMethod !== null);

  return (
    <View style={styles.container}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        <NativeBuysPurchaseSummary
          fiatCurrency={fiatCurrency}
          fiatAmount={fiatAmount}
          payoutAmount={payoutAmount}
          isLoadingQuote={isLoadingQuote}
          selectedQuote={selectedQuote}
          paymentMethod={selectedPaymentMethod}
          onPaymentMethodChange={onPaymentMethodChange}
        />
        <View style={{ height: 16 }} />

        {/* Per-provider quotes */}
        {quotes.map((quote, index) => {
          const sats = providerPayouts[index];
          const isBestOffer = index === 0 && sats !== null;
          const requiresVerification = verificationRequiredByProvider[quote.provider] === true;
          const requiresLogin = loginRequiredByProvider[quote.provider] === true;
          const providerName = getProviderName(quote.provider);

          const subtitle = [
            isBestOffer ? t('nativeBuysBestOffer') : null,
            requiresVerification ? t('nativeBuysVerificationRequiredLabel') : null,
            requiresLogin ? t('nativeBuysLoginToSeePriceLabel') : null,
          ]
            .filter(Boolean)
            .join(' · ');

          return (
            <AquaListItem
              key={quote.id ?? quote.provider}
              iconLeading={
                <ProviderLogo
                  logoUrl={quote.logo}
                  initials={getProviderInitials(providerName)}
                  backgroundColor={theme.colors.surfaceSecondary}
                  textColor={theme.colors.textPrimary}
                />
              }
              title={providerName}
              subtitle={subtitle || undefined}
              subtitleColor={
                requiresVerification || requiresLogin
                  ? theme.colors.accentWarning
                  : isBestOffer
                  ? theme.colors.accentSuccess
                  : undefined
              }
              titleTrailing={fiatAmountStr}
              subtitleTrailing={
                sats !== null ? format.crypto(sats, btcAsset, undefined, { withTicker: true }) : '-'
              }
              selected={
                selectedQuote !== null &&
                (quote.id !== null
                  ? quote.id === selectedQuote.id
                  : quote.provider === selectedQuote.provider)
              }
              onTap={() => onSelectQuote(quote)}
            />
          );
        })}
      </ScrollView>

      <View style={styles.buttonContainer}>
        {amountBoundMessage !== null && (
          <AquaText.caption1
            text={amountBoundMessage}
            style={{ color: theme.colors.accentDanger, textAlign: 'center', marginBottom: 8 }}
          />
        )}
        <AquaButton.primary
          text={t('nativeBuysBuyTitle')}
          onPress={onContinue}
          disabled={!canBuy}
        />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  buttonContainer: {
    paddingHorizontal: 16,
    paddingBottom: 16,
    paddingTop: 8,
  },
  providerIcon: {
    width: 40,
    height: 48,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
