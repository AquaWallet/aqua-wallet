import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { BackHandler, Linking, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AquaCard,
  AquaIcon,
  AquaListItem,
  AquaModalSheet,
  AquaSegmentedControl,
  AquaTopAppBar,
  TransactionSupportRow,
  useAquaToast,
} from '../../../components';
import { Routes, useAppNavigation } from '../../../navigation';
import { useAquaTheme } from '../../../theme/theme';
import { AquaTypography } from '../../../theme/typography';
import { AssetId, useTranslation } from '../../../services';
import { SMS4SatsLogoIcon } from '../icon';
import { SMS4SATS_TELEGRAM_URL } from '../urls';
import { isSms4SatsTerminal, type Sms4SatsInternalService } from '../Sms4SatsInternalService';
import { Sms4SatsFlowState } from '../types';
import { useSms4SatsOrder } from '../hooks/useSms4SatsOrder';
import { RecoveryActions } from './RecoveryActions';
import { SelectionView } from './views/SelectionView';
import { InvoiceView } from './views/InvoiceView';
import { WaitingView } from './views/WaitingView';
import { OrdersView } from './views/OrdersView';
import { CountryPickerSheet } from './pickers/CountryPickerSheet';
import { ServicePickerSheet } from './pickers/ServicePickerSheet';

export const SMS4SatsScreen: React.FC<{ service?: Sms4SatsInternalService }> = ({ service }) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { showToast } = useAquaToast();
  const navigation = useAppNavigation();
  const order = useSms4SatsOrder(service);
  const [entered, setEntered] = useState(false);
  const [detail, setDetail] = useState(false);
  const [tab, setTab] = useState<'buy' | 'orders'>('buy');
  const [countryPickerOpen, setCountryPickerOpen] = useState(false);
  const [servicePickerOpen, setServicePickerOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [failureOpen, setFailureOpen] = useState(false);
  useEffect(() => {
    if (!order.activeOrder) setDetail(false);
  }, [order.activeOrder]);
  const isInvoice = order.flowState === Sms4SatsFlowState.INVOICE;
  const creating = useRef(false);
  const resetSelection = async () => {
    if (await order.changeSelection()) {
      setDetail(false);
      setFailureOpen(false);
      setTab('buy');
    }
  };
  const back = () => {
    if (detail) {
      order.closeOrder();
      setDetail(false);
    } else if (entered) setEntered(false);
    else navigation.goBack();
  };
  const backRef = useRef(back);
  backRef.current = back;
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        backRef.current();
        return true;
      });
      return () => subscription.remove();
    }, []),
  );
  useEffect(() => {
    navigation.setOptions({ gestureEnabled: false });
  }, [navigation]);
  const create = async () => {
    if (creating.current) return;
    creating.current = true;
    setDetail(false);
    setFailureOpen(false);
    try {
      const id = await order.createOrder();
      setDetail(id !== null);
      setFailureOpen(id === null);
    } finally {
      creating.current = false;
    }
  };
  const openSupport = () => {
    setSupportOpen(false);
    void Linking.openURL(SMS4SATS_TELEGRAM_URL).catch(() =>
      showToast(t('sms4satsUnableToOpenTelegram'), { force: true }),
    );
  };
  const addFunds = () => navigation.navigate(Routes.RECEIVE_MENU, { filterAssetId: AssetId.LBTC });
  const title = !entered
    ? t('sms4satsCommunications')
    : detail && isInvoice
    ? t('lnAddressEditConfirmPurchase')
    : 'sms4sats';
  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar
        iconSize={20}
        title={title}
        onBackPressed={back}
        onClose={() => navigation.goBack()}
        actions={
          entered && detail && !isInvoice
            ? [
                <Pressable
                  key="support"
                  accessibilityRole="button"
                  accessibilityLabel={t('commonContactSupport')}
                  onPress={() => setSupportOpen(true)}
                  style={{ padding: 4 }}
                >
                  <AquaIcon.more size={24} color={theme.colors.textPrimary} />
                </Pressable>,
              ]
            : []
        }
      />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {!entered ? (
          <AquaCard.surface borderRadius={8}>
            <AquaListItem
              title="sms4sats"
              subtitle={t('sms4satsCommunicationsSubtitle')}
              iconLeading={
                <View style={[styles.logo, { backgroundColor: theme.colors.surfaceSecondary }]}>
                  <SMS4SatsLogoIcon size={24} />
                </View>
              }
              iconTrailing={
                <AquaIcon.chevronForward size={18} color={theme.colors.textSecondary} />
              }
              onTap={() => {
                setEntered(true);
                setDetail(
                  Boolean(
                    order.activeOrder &&
                      !order.activeOrder.archived &&
                      !isSms4SatsTerminal(order.activeOrder),
                  ),
                );
              }}
            />
          </AquaCard.surface>
        ) : !detail || !order.activeOrder ? (
          <>
            <AquaSegmentedControl
              inactiveTextStyle={AquaTypography.body2}
              options={[
                { value: 'buy', label: t('nativeBuysBuyTitle') },
                { value: 'orders', label: t('sms4satsMyOrders') },
              ]}
              selected={tab}
              onChange={setTab}
              style={{ marginBottom: 24 }}
            />
            {tab === 'buy' ? (
              <SelectionView
                order={order}
                onPickCountry={() => setCountryPickerOpen(true)}
                onPickService={() => setServicePickerOpen(true)}
                onCreate={() => {
                  void create();
                }}
                onAddFunds={addFunds}
              />
            ) : (
              <OrdersView
                order={order}
                onOpen={id => {
                  void order.openOrder(id);
                  setFailureOpen(false);
                  setDetail(true);
                }}
              />
            )}
          </>
        ) : isInvoice ? (
          <InvoiceView
            order={order}
            onAddFunds={addFunds}
            onChangeSelection={() => void resetSelection()}
          />
        ) : order.activeOrder ? (
          <WaitingView
            order={order}
            onDone={() => {
              order.closeOrder();
              setDetail(false);
              setTab('orders');
            }}
            onRetry={() => {
              void resetSelection();
            }}
          />
        ) : null}
        {entered && <RecoveryActions order={order} />}
      </ScrollView>
      <CountryPickerSheet
        visible={countryPickerOpen}
        countries={order.countries}
        selected={order.selectedCountry}
        onClose={() => setCountryPickerOpen(false)}
        onSelect={country => {
          void order.selectCountry(country);
          setCountryPickerOpen(false);
        }}
      />
      <ServicePickerSheet
        visible={servicePickerOpen}
        services={order.services}
        selected={order.selectedService}
        onClose={() => setServicePickerOpen(false)}
        onSelect={service => {
          void order.selectService(service);
          setServicePickerOpen(false);
        }}
      />
      <Modal
        statusBarTranslucent
        transparent
        visible={supportOpen}
        animationType="fade"
        onRequestClose={() => setSupportOpen(false)}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={() => setSupportOpen(false)} />
        <View
          style={[
            styles.supportMenu,
            { top: insets.top + 44, backgroundColor: theme.colors.surfacePrimary },
          ]}
        >
          <TransactionSupportRow onPress={openSupport} />
        </View>
      </Modal>
      <AquaModalSheet
        visible={failureOpen}
        onClose={() => {
          setFailureOpen(false);
          setDetail(false);
        }}
        title={t('sms4satsOrderFailed')}
        message={order.failureMessage || t('sms4satsRequestFailed')}
        icon={<AquaIcon.danger size={24} color={theme.colors.textInverse} />}
        iconVariant="danger"
        primaryButtonText={t('tryAgain')}
        onPrimaryButtonPress={() => {
          setFailureOpen(false);
          void create();
        }}
        secondaryButtonText={t('sms4satsChangeSelection')}
        onSecondaryButtonPress={() => {
          void resetSelection();
        }}
      />
    </SafeAreaView>
  );
};
const styles = StyleSheet.create({
  container: { flex: 1 },
  logo: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  content: { flexGrow: 1, padding: 16 },
  supportMenu: {
    position: 'absolute',
    right: 16,
    width: 240,
    borderRadius: 8,
    overflow: 'hidden',
    elevation: 6,
  },
});
