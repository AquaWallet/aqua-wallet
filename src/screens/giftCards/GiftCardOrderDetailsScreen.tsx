import React, { Fragment, useState } from 'react';
import { Alert, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { RouteProp } from '@react-navigation/native';
import {
  AquaCard,
  AquaDivider,
  AquaIcon,
  AquaListItem,
  AquaModalSheet,
  AquaOverflowMenu,
  AquaSkeleton,
  AquaTopAppBar,
  EmptyListState,
  GiftCardHero,
  VisibilityToggleButton,
  useCopyToClipboard,
  type AquaOverflowMenuItem,
} from '../../components';
import { useLaunchUrl } from '../../hooks';
import { Routes, useAppNavigation, useRoute, type RootStackParamList } from '../../navigation';
import {
  Asset,
  AssetId,
  formatGiftCardAmount,
  giftCardProviderLabel,
  isFinalPaymentPhase,
  useErrorMessage,
  useGiftCardOrderDetails,
  useTranslation,
  useUtils,
  type GiftCardCode,
  type GiftCardOrderDetails,
} from '../../services';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme';

const HEADER_ICON_SIZE = 24;
const MASKED_CODE = '••••';
const BTC_ASSET = Asset.fromId(AssetId.BTC);

const RedeemLinkRow: React.FC<{ url: string }> = ({ url }) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const openUrl = useLaunchUrl(url);

  return (
    <AquaListItem
      title={t('giftCardOrderRedeem')}
      titleColor={theme.colors.accentBrand}
      iconTrailing={<AquaIcon.externalLink size={18} color={theme.colors.textSecondary} />}
      onTap={openUrl}
    />
  );
};

interface CodeSectionProps {
  order: GiftCardOrderDetails;
  isCodeVisible: boolean;
}

const CodeSection: React.FC<CodeSectionProps> = ({ order, isCodeVisible }) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const copyToClipboard = useCopyToClipboard();

  if (order.phase === 'failed') {
    return (
      <AquaListItem
        title={t('giftCardOrderFailedTitle')}
        subtitle={t('giftCardOrderFailedMessage')}
        iconLeading={<AquaIcon.warning size={24} color={theme.colors.accentDanger} />}
      />
    );
  }

  if (order.codes.length === 0) {
    return (
      <AquaListItem
        title={t('giftCardOrderCodePendingTitle')}
        subtitle={t('giftCardOrderCodePendingMessage', {
          provider: giftCardProviderLabel(order.provider),
        })}
        iconLeading={<AquaIcon.pending size={24} color={theme.colors.textSecondary} />}
      />
    );
  }

  const rows = order.codes.flatMap((code: GiftCardCode, codeIndex) => [
    ...code.fields.map((field, fieldIndex) => (
      <AquaListItem
        key={`field-${codeIndex}-${fieldIndex}`}
        title={field.label}
        subtitleTrailing={isCodeVisible ? field.value : MASKED_CODE}
        subtitleTrailingColor={theme.colors.textPrimary}
        onTap={() => copyToClipboard(field.value, field.label)}
      />
    )),
    ...(code.redeemUrl ? [<RedeemLinkRow key={`redeem-${codeIndex}`} url={code.redeemUrl} />] : []),
  ]);

  return (
    <>
      {rows.map((row, index) => (
        <Fragment key={row.key}>
          {index > 0 ? <AquaDivider /> : null}
          {row}
        </Fragment>
      ))}
    </>
  );
};

export const GiftCardOrderDetailsScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const navigation = useAppNavigation();
  const { format } = useUtils();
  const { formatError } = useErrorMessage();
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.GIFT_CARDS_ORDER_DETAILS>>();
  const { provider, orderId } = route.params;
  const { order, isLoading, deleteOrder } = useGiftCardOrderDetails(provider, orderId);
  const [isCodeVisible, setIsCodeVisible] = useState(true);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);

  const handleDelete = async () => {
    try {
      await deleteOrder();
      navigation.goBack();
    } catch (error) {
      Alert.alert(t('error'), formatError(error), [{ text: t('ok') }]);
    } finally {
      setIsConfirmingDelete(false);
    }
  };

  const menuItems: AquaOverflowMenuItem[] =
    order && isFinalPaymentPhase(order.phase)
      ? [
          {
            key: 'delete',
            label: t('giftCardDeleteCard'),
            onPress: () => setIsConfirmingDelete(true),
          },
        ]
      : [];

  const actions = [
    ...(order && order.codes.length > 0
      ? [
          <VisibilityToggleButton
            key="visibility"
            isBalanceVisible={isCodeVisible}
            onBalanceVisibilityChanged={setIsCodeVisible}
            size={HEADER_ICON_SIZE}
          />,
        ]
      : []),
    <AquaOverflowMenu key="menu" items={menuItems} />,
  ];

  const renderContent = () => {
    if (isLoading) {
      return (
        <AquaSkeleton.Group gap={spacing.m1}>
          <AquaSkeleton.Box width="100%" height={200} borderRadius={16} />
          <AquaSkeleton.Text lines={2} lastLineWidth="60%" />
          <AquaSkeleton.Box width="100%" height={64} borderRadius={8} />
        </AquaSkeleton.Group>
      );
    }

    if (!order) {
      return (
        <EmptyListState
          icon={<AquaIcon.gift size={32} color={theme.colors.textSecondary} />}
          title={t('giftCardNotFoundTitle')}
          subtitle={t('giftCardNotFoundMessage')}
        />
      );
    }

    return (
      <>
        <GiftCardHero
          name={order.name}
          imageUrl={order.imageUrl}
          imageShape="wide"
          imageCrop={order.imageCrop}
          amount={formatGiftCardAmount(order.amountFiat, {
            currency: order.currency,
            currencySymbol: null,
          })}
          reward={
            order.discount > 0
              ? t('giftCardOrderReward', {
                  amount: format.crypto(order.discount, BTC_ASSET, undefined, {
                    withTicker: true,
                    sign: 'always',
                  }),
                })
              : undefined
          }
        />
        <AquaCard.surface borderRadius={8} elevation={0}>
          <CodeSection order={order} isCodeVisible={isCodeVisible} />
        </AquaCard.surface>
      </>
    );
  };

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar
        title={t('giftCardOrderDetailsTitle')}
        onBackPressed={() => navigation.goBack()}
        actions={actions}
      />
      <ScrollView contentContainerStyle={styles.content}>{renderContent()}</ScrollView>
      <AquaModalSheet
        visible={isConfirmingDelete}
        onClose={() => setIsConfirmingDelete(false)}
        title={t('giftCardDeleteCardTitle')}
        message={
          order?.phase === 'failed'
            ? t('giftCardDeleteFailedOrderMessage')
            : t('giftCardDeleteCardMessage')
        }
        primaryButtonText={t('giftCardDeleteCard')}
        primaryButtonVariant="error"
        onPrimaryButtonPress={handleDelete}
        secondaryButtonText={t('cancel')}
        onSecondaryButtonPress={() => setIsConfirmingDelete(false)}
        icon={<AquaIcon.warning color={theme.colors.textInverse} size={24} />}
        iconVariant="warning"
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    padding: spacing.m1,
    gap: spacing.m2,
  },
});
