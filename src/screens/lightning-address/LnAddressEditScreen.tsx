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
import { AquaTopAppBar, AquaText, AquaListItem, AquaCard, AquaIcon } from '../../components';
import { AquaModalSheet } from '../../components/Modal/AquaModalSheet';
import { AquaAssetSelector } from '../../components/AssetSelector';
import { ConfirmationSlider } from '../../components/send/ConfirmationSlider';
import { useAppNavigation, Routes } from '../../navigation';
import type { RootStackParamList } from '../../navigation';
import {
  AssetId,
  Asset,
  AssetMenuType,
  type AssetUiModel,
  useBalance,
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
  const { format } = useUtils();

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
          subtitle: asset.getSelectorSubtitle('send'),
          formattedBalance: format.crypto(balance, asset),
        },
        [],
      );
    }
    return map;
  }, [walletAssets, lbtcAsset, usdtAsset, lbtcBalance, usdtBalance, format]);

  const feeLbtcFormatted = product ? format.crypto(product.lbtcSatsPrice, lbtcAsset) : null;
  const feeUsdFormatted = product
    ? format.crypto(product.usdtBaseUnitsPrice, usdtAsset, undefined, {
        withTicker: true,
        decimalPlaces: 2,
      })
    : null;

  const payAmount =
    paymentRequest && selectedAsset ? format.crypto(paymentRequest.amount, selectedAsset) : null;

  const title = step === 'pay' ? t('lnAddressEditPayWith') : t('lnAddressEditConfirmPurchase');
  const sliderEnabled = !isSubmitting && !isLoadingPaymentRequest && paymentRequest != null;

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
            <AquaAssetSelector
              type={AssetMenuType.SEND}
              assets={payableAssets}
              onAssetSelected={asset => {
                if (asset) selectAsset(asset);
              }}
            />
          </View>

          {/* Page 1 — Confirm Purchase */}
          <View style={styles.page}>
            <ScrollView
              contentContainerStyle={styles.confirmContent}
              showsVerticalScrollIndicator={false}
            >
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
                  titleTrailing={feeUsdFormatted ?? '-'}
                  subtitleTrailing={feeLbtcFormatted ?? '-'}
                  backgroundColor={theme.colors.surfacePrimary}
                />
              </AquaCard.surface>

              {isLoadingPaymentRequest ? (
                <ActivityIndicator color={theme.colors.accentBrand} style={styles.loader} />
              ) : payAmount != null ? (
                <AquaCard.surface borderRadius={8} style={styles.card}>
                  <AquaListItem
                    title={t('amount')}
                    titleTrailing={payAmount}
                    backgroundColor={theme.colors.surfacePrimary}
                  />
                </AquaCard.surface>
              ) : null}

              <View style={styles.warning}>
                <AquaIcon.warning size={16} color={theme.colors.accentWarning} />
                <AquaText.caption1
                  text={t('lightningAddressChangeWarning')}
                  color={theme.colors.textSecondary}
                  style={styles.warningText}
                />
              </View>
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
  confirmContent: { padding: 16, gap: 12 },
  card: { overflow: 'hidden' },
  loader: { marginTop: 24 },
  warning: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingHorizontal: 4,
  },
  warningText: { flex: 1 },
  sliderContainer: {
    padding: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
