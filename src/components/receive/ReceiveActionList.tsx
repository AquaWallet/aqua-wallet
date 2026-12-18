import React from 'react';
import { StyleSheet } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { AquaTypography } from '../../theme/typography';
import { AquaCard } from '../Card/AquaCard';
import { AquaListItem } from '../ListItem/AquaListItem';
import { AquaIcon } from '../Icon/AquaIcon';
import { AquaAssetIcon } from '../Icon/AquaAssetIcon';
import { Asset, useUtils, DisplayUnit, CurrencyCode, useTranslation } from '../../services';

export interface ReceiveActionListProps {
  asset: Asset | null;
  amount?: number;
  inputUnit?: DisplayUnit;
  inputCurrency?: CurrencyCode;
  onSetAmount?: () => void;
  onGenerateNewAddress?: () => void;
  onSelectNetwork?: () => void;
  showDirectPegIn?: boolean;
  onDirectPegIn?: () => void;
}

export const ReceiveActionList: React.FC<ReceiveActionListProps> = ({
  asset,
  amount,
  inputUnit,
  inputCurrency,
  onSetAmount,
  onGenerateNewAddress,
  onSelectNetwork,
  showDirectPegIn = false,
  onDirectPegIn,
}) => {
  const { theme } = useAquaTheme();
  const { format } = useUtils();
  const { t } = useTranslation();

  if (!asset) return null;

  const showAmountInput = !asset.isAltUsdt() && !asset.isLightning();
  const showRegenerateAddress = asset.isBTC() || (asset.isLiquidNetwork() && !asset.isAltUsdt());
  const showSelectNetwork = asset.isUsdtLiquid() || asset.isAltUsdt();
  // Defense-in-depth: even if caller passes showDirectPegIn=true, only render for L-BTC
  const renderDirectPegIn = showDirectPegIn && asset.isLBTC();

  if (!showAmountInput && !showRegenerateAddress && !showSelectNetwork && !renderDirectPegIn) {
    return null;
  }

  // Render order: Select Network → Set Amount → Direct Peg-In → Generate New Address.
  // showSeparator renders a divider BELOW the item, so each expression must only
  // reference rows that appear AFTER the current one.
  return (
    <AquaCard.surface style={styles.card}>
      {showSelectNetwork && (
        <AquaListItem
          title={t('network')}
          titleTrailing={asset.getNetworkDisplayName()}
          titleTrailingTextStyle={AquaTypography.body2SemiBold}
          onTap={onSelectNetwork}
          iconLeading={<AquaAssetIcon asset={asset} size={24} />}
          iconTrailing={<AquaIcon.chevronForward color={theme.colors.textSecondary} size={18} />}
          backgroundColor="transparent"
          showSeparator={showAmountInput || renderDirectPegIn || showRegenerateAddress}
        />
      )}

      {showAmountInput && (
        <AquaListItem
          title={amount ? t('amount') : t('setAmount')}
          subtitle={
            amount
              ? format.crypto(amount, asset, inputUnit, { withTicker: true }, inputCurrency)
              : undefined
          }
          onTap={onSetAmount}
          iconLeading={<AquaIcon.edit color={theme.colors.textSecondary} size={24} />}
          iconTrailing={<AquaIcon.chevronForward color={theme.colors.textSecondary} size={18} />}
          backgroundColor="transparent"
          showSeparator={renderDirectPegIn || showRegenerateAddress}
        />
      )}

      {renderDirectPegIn && (
        <AquaListItem
          title={t('directPegIn')}
          onTap={onDirectPegIn}
          iconLeading={<AquaIcon.pegIn color={theme.colors.textSecondary} size={24} />}
          iconTrailing={<AquaIcon.chevronForward color={theme.colors.textSecondary} size={18} />}
          backgroundColor="transparent"
          showSeparator={showRegenerateAddress}
        />
      )}

      {showRegenerateAddress && (
        <AquaListItem
          title={t('receiveAssetScreenGenerateNewAddress')}
          onTap={onGenerateNewAddress}
          iconLeading={<AquaIcon.redo color={theme.colors.textSecondary} size={24} />}
          backgroundColor="transparent"
        />
      )}
    </AquaCard.surface>
  );
};

const styles = StyleSheet.create({
  card: {
    overflow: 'hidden',
  },
});
