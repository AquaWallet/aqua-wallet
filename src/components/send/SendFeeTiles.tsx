import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import {
  Asset,
  DisplayUnit,
  PRIORITY_CONFIRMATION_TIME_KEYS,
  PRIORITY_LABEL_KEYS,
  useExchangeRate,
  useTranslation,
  useUtils,
  type CurrencyCode,
  type FeeChoice,
  type SendFeeOption,
  type TaxiWait,
} from '../../services';
import { AquaFeeTile } from '../Tile/AquaFeeTile';
import { AquaAssetIcon } from '../Icon';
import { AquaButton } from '../Button/AquaButton';
import { AquaText } from '../Text/AquaText';
import { FadingHorizontalScroll } from '../FadingHorizontalScroll';

export interface SendFeeTilesProps {
  options: SendFeeOption[];
  selectedFee: SendFeeOption | null;
  onSelect: (choice: FeeChoice) => void;
  /** Liquid keeps its side-by-side tiles and never offers a custom rate. */
  isBitcoin: boolean;
  taxiWait?: TaxiWait | null;
  /** Present iff a custom rate is offered; renders the custom tile. */
  onCustomFeePress?: () => void;
  inputUnit?: DisplayUnit;
  inputCurrency?: CurrencyCode;
}

const FIAT_LINE_SPACER = ' ';

const useFeeTileAmounts = (inputUnit?: DisplayUnit, inputCurrency?: CurrencyCode) => {
  const { format } = useUtils();
  const { rate: fiatRate, satoshiToFiat, currency } = useExchangeRate(inputCurrency);

  return {
    crypto: (option: SendFeeOption) =>
      format.crypto(
        option.feeAmount,
        Asset.fromId(option.feeAssetId),
        inputUnit,
        { withTicker: true, compactStablecoin: true, revealSubCent: true },
        inputCurrency,
      ),
    // AquaFeeTile drops a falsy fiat line: '' removes the row, a space keeps its height so the
    // L-USDt fee — which has no fiat conversion — stays aligned with its L-BTC sibling.
    fiat: (option: SendFeeOption): string => {
      if (option.build === 'taxi') return FIAT_LINE_SPACER;
      if (!fiatRate) return '';
      return format.fiat(satoshiToFiat(option.feeAmount), currency, { approx: true });
    },
  };
};

/** Nothing payable: keep the first tile highlighted-but-disabled. */
const highlightedOption = (options: SendFeeOption[], selectedFee: SendFeeOption | null) =>
  selectedFee ?? (options.some(option => option.isEnabled) ? null : options[0] ?? null);

export const SendFeeTiles: React.FC<SendFeeTilesProps> = ({ isBitcoin, ...props }) =>
  isBitcoin ? <BitcoinFeeTiles {...props} /> : <LiquidFeeTiles {...props} />;

type FeeTilesProps = Omit<SendFeeTilesProps, 'isBitcoin'>;

const BitcoinFeeTiles: React.FC<FeeTilesProps> = ({
  options,
  selectedFee,
  onSelect,
  onCustomFeePress,
  inputUnit,
  inputCurrency,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const { format } = useUtils();
  const amounts = useFeeTileAmounts(inputUnit, inputCurrency);

  const highlighted = highlightedOption(options, selectedFee);
  const customFee =
    selectedFee?.choice.kind === 'custom' && selectedFee.build === 'gdk' ? selectedFee : null;

  return (
    <>
      <AquaText.body1SemiBold
        text={t('networkFees')}
        color={theme.colors.textPrimary}
        style={styles.title}
      />

      <FadingHorizontalScroll gap={8}>
        {options.map(option => {
          if (option.choice.kind !== 'tier' || option.speed === null) return null;
          return (
            <AquaFeeTile.bitcoin
              key={option.speed}
              title={t(PRIORITY_LABEL_KEYS[option.choice.priority])}
              time={t(PRIORITY_CONFIRMATION_TIME_KEYS[option.speed])}
              rate={format.feeRate(option.feeRate)}
              amountCrypto={amounts.crypto(option)}
              amountFiat={amounts.fiat(option)}
              isSelected={highlighted === option}
              isEnabled={option.isEnabled}
              onTap={option.isEnabled ? () => onSelect(option.choice) : undefined}
            />
          );
        })}

        {onCustomFeePress &&
          (customFee ? (
            <AquaFeeTile.bitcoin
              title={t('sendAssetReviewScreenConfirmCustomFeeButton')}
              time={
                customFee.speed !== null
                  ? t(PRIORITY_CONFIRMATION_TIME_KEYS[customFee.speed])
                  : undefined
              }
              rate={format.feeRate(customFee.feeRate)}
              amountCrypto={amounts.crypto(customFee)}
              amountFiat={amounts.fiat(customFee)}
              isSelected
              onTap={onCustomFeePress}
            />
          ) : (
            <AquaFeeTile.bitcoin
              title={t('sendAssetReviewScreenConfirmCustomFeeButton')}
              actionLabel={t('sendFeeSetCustomFee')}
              onTap={onCustomFeePress}
            />
          ))}
      </FadingHorizontalScroll>

      {onCustomFeePress && customFee && (
        <View style={styles.editCustomFee}>
          <AquaButton.utility text={t('sendFeeEditCustomFee')} onPress={onCustomFeePress} />
        </View>
      )}
    </>
  );
};

const LiquidFeeTiles: React.FC<FeeTilesProps> = ({
  options,
  selectedFee,
  onSelect,
  taxiWait,
  inputUnit,
  inputCurrency,
}) => {
  const { t } = useTranslation();
  const { units } = useUtils();
  const amounts = useFeeTileAmounts(inputUnit, inputCurrency);

  const awaitedFeeAsset = taxiWait ? Asset.fromId(taxiWait.feeAssetId) : null;
  // A single Liquid option is the whole fee, so its tile is always selected.
  const isLone = options.length === 1 && !awaitedFeeAsset;
  const highlighted = highlightedOption(options, selectedFee);

  return (
    <>
      <View style={styles.feeGrid}>
        {options.map(option => {
          const feeAsset = Asset.fromId(option.feeAssetId);
          return (
            <AquaFeeTile.liquid
              key={option.choice.kind}
              title={
                isLone
                  ? t('sendAssetCompleteScreenFeeLabel')
                  : units.getAssetUnitLabel(feeAsset, DisplayUnit.BTC)
              }
              icon={!isLone ? <AquaAssetIcon asset={feeAsset} size={18} /> : undefined}
              amountCrypto={amounts.crypto(option)}
              amountFiat={amounts.fiat(option)}
              isSelected={isLone || highlighted === option}
              isEnabled={option.isEnabled}
              onTap={option.isEnabled ? () => onSelect(option.choice) : undefined}
              style={styles.liquidTile}
            />
          );
        })}
        {awaitedFeeAsset && (
          <AquaFeeTile.liquid
            title={units.getAssetUnitLabel(awaitedFeeAsset, DisplayUnit.BTC)}
            icon={<AquaAssetIcon asset={awaitedFeeAsset} size={18} />}
            amountCrypto="—"
            amountFiat={FIAT_LINE_SPACER}
            isLoading={taxiWait?.kind === 'syncing'}
            isEnabled={false}
            style={styles.liquidTile}
          />
        )}
      </View>

      <View style={{ height: 16 }} />
    </>
  );
};

const styles = StyleSheet.create({
  title: {
    marginBottom: 16,
  },
  editCustomFee: {
    alignItems: 'flex-end',
    marginTop: 16,
  },
  feeGrid: {
    flexDirection: 'row',
    gap: 16,
  },
  liquidTile: {
    flex: 1,
    height: 164,
  },
});
