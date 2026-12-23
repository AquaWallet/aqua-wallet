import React, { useRef, useEffect } from 'react';
import {
  View,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Animated,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRoute, RouteProp } from '@react-navigation/native';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';
import { AquaParagraphLineHeight } from '../../theme/typography';
import {
  AquaTopAppBar,
  AquaText,
  AquaListItem,
  AquaCard,
  AquaIcon,
  AquaTransactionSummary,
} from '../../components';
import { AquaModalSheet } from '../../components/Modal/AquaModalSheet';
import { AquaAssetSelector } from '../../components/AssetSelector';
import { ConfirmationSlider } from '../../components/send/ConfirmationSlider';
import { SendFeeSection } from '../../components/send/SendFeeSection';
import { RetryErrorCard } from '../../components/send/RetryErrorCard';
import { useAppNavigation, Routes } from '../../navigation';
import type { RootStackParamList } from '../../navigation';
import {
  AssetId,
  Asset,
  AssetMenuType,
  type AssetUiModel,
  useAmountValidation,
  useBalance,
  useSpendableBalance,
  useExchangeRate,
  useLnAddressEdit,
  useTranslation,
  useUtils,
  useWallet,
} from '../../services';

export const LnAddressEditScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const { width: screenWidth } = useWindowDimensions();
  const navigation = useAppNavigation();
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.LN_ADDRESS_EDIT>>();
  const { username } = route.params;

  const { assets: walletAssets } = useWallet();
  const { format, units, displayUnit } = useUtils();
  const { rate, satoshiToFiat, currency } = useExchangeRate();

  const lbtcAsset = Asset.fromId(AssetId.LBTC);
  const usdtAsset = Asset.fromId(AssetId.USDT_LIQUID);
  const lbtcBalance = useBalance(lbtcAsset);
  const usdtBalance = useBalance(usdtAsset);

  const {
    newAddress,
    step,
    product,
    selectedAsset,
    paymentRequest,
    fee,
    isLoadingPaymentRequest,
    isSubmitting,
    submitError,
    submitSuccess,
    selectAsset,
    submit,
    reset,
  } = useLnAddressEdit(username);

  const pageAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(pageAnim, {
      toValue: step === 'confirm' ? 1 : 0,
      duration: 200,
      useNativeDriver: true,
    }).start();
  }, [step, pageAnim]);

  const translateX = pageAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -screenWidth],
  });

  const payableAssets = React.useMemo(() => {
    const map = new Map<AssetUiModel, AssetUiModel[]>();
    const payableEntries: [AssetId, Asset, number][] = [
      [AssetId.LBTC, lbtcAsset, lbtcBalance],
      [AssetId.USDT_LIQUID, usdtAsset, usdtBalance],
    ];
    for (const [id, fallbackAsset, balance] of payableEntries) {
      const asset = walletAssets.find(a => a.id === id) ?? fallbackAsset;
      map.set(
        {
          asset,
          name: asset.getHomeDisplayName(),
          subtitle: units.getAssetUnitLabel(asset),
          formattedBalance: format.crypto(balance, asset, undefined, { compactStablecoin: true }),
          formattedFiatBalance:
            rate && asset.hasFiatRate() ? format.fiat(satoshiToFiat(balance)) : '',
        },
        [],
      );
    }
    return map;
  }, [
    walletAssets,
    lbtcAsset,
    usdtAsset,
    lbtcBalance,
    usdtBalance,
    format,
    units,
    rate,
    satoshiToFiat,
  ]);

  const productPrice =
    product && selectedAsset
      ? selectedAsset.isUsdtLiquid()
        ? product.usdtBaseUnitsPrice
        : product.lbtcSatsPrice
      : null;
  const price = paymentRequest?.amountBaseUnits ?? productPrice;
  const spendableBalance = useSpendableBalance(selectedAsset ?? lbtcAsset);
  const balanceCheck = useAmountValidation({
    amount: price ?? 0,
    balance: spendableBalance,
    target: { kind: 'crypto', asset: selectedAsset ?? lbtcAsset, displayUnit, currency },
  });
  const isInsufficientFunds = price != null && balanceCheck.reason === 'insufficientFunds';
  const priceFiat =
    price != null && selectedAsset?.hasFiatRate() && rate ? satoshiToFiat(price) : null;
  const formatPrice = (withTicker: boolean) =>
    price != null && selectedAsset
      ? format.crypto(price, selectedAsset, undefined, { withTicker, compactStablecoin: true })
      : null;
  const priceCryptoWithTicker = formatPrice(true);
  const priceFiatFormatted = priceFiat != null ? format.fiat(priceFiat, currency) : null;

  const title = step === 'pay' ? t('lnAddressEditPayWith') : t('lnAddressEditConfirmPurchase');
  const sliderEnabled =
    !isSubmitting &&
    !isLoadingPaymentRequest &&
    paymentRequest != null &&
    !isInsufficientFunds &&
    fee.canSend;

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar title={title} showBackButton onBackPressed={() => navigation.goBack()} />

      <View style={styles.pages}>
        <Animated.View style={[styles.pagesInner, { transform: [{ translateX }] }]}>
          {/* Page 0 — Pay With */}
          <View style={styles.page}>
            <View style={styles.payWithContent}>
              <AquaAssetSelector
                type={AssetMenuType.SEND}
                assets={payableAssets}
                onAssetSelected={asset => {
                  if (asset) selectAsset(asset);
                }}
              />
            </View>
          </View>

          {/* Page 1 — Confirm Purchase */}
          <View style={styles.page}>
            <ScrollView
              contentContainerStyle={styles.confirmContent}
              showsVerticalScrollIndicator={false}
            >
              {price != null && selectedAsset ? (
                <AquaTransactionSummary
                  asset={selectedAsset}
                  assetTicker={units.getAssetUnitLabel(selectedAsset)}
                  amountCrypto={formatPrice(false) ?? ''}
                  amountFiat={priceFiat != null ? format.fiat(-priceFiat, currency) : undefined}
                />
              ) : null}

              <View style={styles.info}>
                <AquaCard.surface borderRadius={8} style={styles.card}>
                  <AquaListItem
                    title={t('newLightningAddress')}
                    subtitle={newAddress}
                    titleColor={theme.colors.textSecondary}
                    subtitleColor={theme.colors.textPrimary}
                    backgroundColor={theme.colors.surfacePrimary}
                    showSeparator
                  />
                  <AquaListItem
                    title={t('totalFees')}
                    titleTrailing={priceFiatFormatted ?? priceCryptoWithTicker ?? '-'}
                    subtitleTrailing={priceFiatFormatted ? priceCryptoWithTicker ?? '-' : undefined}
                    backgroundColor={theme.colors.surfacePrimary}
                  />
                </AquaCard.surface>

                <AquaText.body2Medium
                  text={t('lnAddressEditBottomSheetSubtitle')}
                  color={theme.colors.textSecondary}
                  textAlign="center"
                  height={AquaParagraphLineHeight.body2}
                />
              </View>

              {isInsufficientFunds ? (
                <RetryErrorCard
                  title={balanceCheck.error ?? ''}
                  message={balanceCheck.balanceOverride}
                  style={styles.balanceError}
                />
              ) : isLoadingPaymentRequest || fee.status === 'estimating' ? (
                <ActivityIndicator color={theme.colors.accentBrand} style={styles.loader} />
              ) : (
                <SendFeeSection fee={fee} onRetry={fee.retry} />
              )}
            </ScrollView>

            <View
              style={[
                styles.sliderContainer,
                { borderTopColor: theme.colors.surfaceBorderPrimary },
              ]}
            >
              <ConfirmationSlider
                text={t('lnAddressEditSlideToChange')}
                onConfirm={submit}
                enabled={sliderEnabled}
                sliderState={isSubmitting ? 'inProgress' : 'initial'}
              />
            </View>
          </View>
        </Animated.View>
      </View>

      <AquaModalSheet
        visible={submitSuccess}
        onClose={() => {
          reset();
          navigation.navigate(Routes.ACCOUNT_SETTINGS);
        }}
        title={t('lnAddressEditPaymentApproved')}
        message={t('lnAddressEditPaymentApprovedMessage')}
        primaryButtonText={t('ok')}
        onPrimaryButtonPress={() => {
          reset();
          navigation.navigate(Routes.ACCOUNT_SETTINGS);
        }}
        icon={<AquaIcon.checkCircle color={theme.colors.textInverse} size={24} />}
        iconVariant="success"
      />

      <AquaModalSheet
        visible={submitError != null}
        onClose={() => {
          reset();
          navigation.navigate(Routes.ACCOUNT_SETTINGS);
        }}
        title={t('lnAddressChangeFailed')}
        message={t('lnAddressChangeFailedMessage')}
        primaryButtonText={t('ok')}
        onPrimaryButtonPress={() => {
          reset();
          navigation.navigate(Routes.ACCOUNT_SETTINGS);
        }}
        secondaryButtonText={t('commonContactSupport')}
        onSecondaryButtonPress={() => navigation.navigate(Routes.HELP_SUPPORT)}
        icon={<AquaIcon.warning color={theme.colors.textInverse} size={24} />}
        iconVariant="warning"
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  pages: { flex: 1, overflow: 'hidden' },
  pagesInner: { flex: 1, flexDirection: 'row', width: '200%' },
  page: { flex: 1 },
  payWithContent: { flex: 1, padding: 16 },
  confirmContent: { padding: spacing.m1 },
  info: { marginTop: spacing.m2, marginBottom: spacing.s, gap: spacing.m1 },
  card: { overflow: 'hidden' },
  loader: { marginTop: spacing.m1 },
  balanceError: { marginTop: spacing.m1 },
  sliderContainer: {
    padding: spacing.m1,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
