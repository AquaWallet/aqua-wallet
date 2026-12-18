import '../../kit/smsUiSetup';
import React from 'react';
import { BackHandler, Platform } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import { SMS4SatsScreen } from '../../../src/plugins/sms4sats/screens/SMS4SatsScreen';
import { createSmsHarness, settleSms } from '../../kit/smsHarness';
import { sms4SatsOrder as order } from '../../kit/models';
import { t } from '../../../src/i18n';
import { forceLTRText } from '../../../src/theme/rtl';
import { pluginDatabase } from '../../kit/fakes/pluginDatabase';
import { SMS4SATS_TABLE } from '../../../src/plugins/sms4sats/schema';
import { Sms4SatsHttpError } from '../../../src/plugins/sms4sats/api';

let harness: Awaited<ReturnType<typeof createSmsHarness>>;
beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  harness.service.shutdown();
  jest.useRealTimers();
  jest.restoreAllMocks();
});
async function open(saved = [] as ReturnType<typeof order>[]) {
  harness = await createSmsHarness(order(), saved);
  await harness.service.selectService(order().service);
  const screen = await render(<SMS4SatsScreen service={harness.service} />, {
    wrapper: harness.Wrapper,
  });
  await act(settleSms);
  await fireEvent.press(screen.getByText(t('sms4satsCommunicationsSubtitle')));
  return screen;
}

it('shows repeated checkout failures without opening an old order or leaving a blank page', async () => {
  const screen = await open([order('failed')]);
  harness.api.createOrder.mockRejectedValue(new Sms4SatsHttpError(503, 'UPSTREAM_ERROR'));
  await act(async () => await fireEvent.press(screen.getByText(t('sms4satsCreateOrder'))));
  await act(async () => jest.advanceTimersByTimeAsync(400));
  expect(screen.getByText(t('sms4satsOrderFailed'))).toBeTruthy();
  await act(async () => await fireEvent.press(screen.getAllByText(t('tryAgain')).at(-1)!));
  await act(async () => jest.advanceTimersByTimeAsync(400));
  expect(harness.api.createOrder).toHaveBeenCalledTimes(2);
  expect(screen.getByText(t('sms4satsOrderFailed'))).toBeTruthy();
  expect(harness.service.getState().activeOrder).toBeNull();
  await screen.unmount();
});

it('opens a failed history order as details without creating a checkout', async () => {
  const screen = await open([order('failed')]);
  await fireEvent.press(screen.getByText(t('sms4satsMyOrders')));
  const row = screen.getByRole('button', { name: /^Telegram,/ });
  await act(() => row.props.onAccessibilityTap());
  await act(settleSms);
  expect(screen.getByText(forceLTRText('order-1'))).toBeTruthy();
  expect(screen.getByText(t('sms4satsOrderUnpaidEnded'))).toBeTruthy();
  expect(screen.queryByText(t('sms4satsGettingNumber'))).toBeNull();
  expect(screen.queryByText(t('sms4satsOrderFailed'))).toBeNull();
  expect(harness.api.createOrder).not.toHaveBeenCalled();
  await screen.unmount();
});

it('preserves unpaid orders on Back and removes its hardware listener behind Add Funds', async () => {
  const spy = jest.spyOn(BackHandler, 'addEventListener');
  const screen = await open([order()]);
  expect(harness.navigation.setOptions).toHaveBeenCalledWith({ gestureEnabled: false });
  const listenerCount = spy.mock.calls.length;
  await act(async () => jest.advanceTimersByTimeAsync(5000));
  expect(spy.mock.calls.length).toBe(listenerCount);
  const subscription = spy.mock.results.at(-1)!.value;
  const remove = jest.spyOn(subscription, 'remove');
  await act(async () => harness.focus(false));
  expect(remove).toHaveBeenCalledTimes(1);
  expect(harness.api.cancelOrder).not.toHaveBeenCalled();
  await act(async () => harness.focus(true));
  await act(() => spy.mock.calls.at(-1)![1]({ type: 'hardwareBackPress', timeStamp: Date.now() }));
  expect(harness.api.cancelOrder).not.toHaveBeenCalled();
  expect(harness.service.getState().activeOrder).toBeNull();
  expect(screen.getByText(t('sms4satsViewOrder'))).toBeTruthy();
  await screen.unmount();
});

it('shows payment errors in the Android 13+ toast instead of silently dropping them', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  jest.spyOn(Platform, 'Version', 'get').mockReturnValue(33);
  const screen = await open([order()]);
  await act(async () => harness.service.payOrder(1, 'order-1'));
  expect(screen.getAllByText(t('sms4satsPriceChanged')).length).toBeGreaterThan(0);
  expect(harness.context.payments.payLightningInvoice).not.toHaveBeenCalled();
  await screen.unmount();
});

it('returns to Communications on the first Back after archiving an inaccessible order', async () => {
  const spy = jest.spyOn(BackHandler, 'addEventListener');
  const screen = await open([order('waiting_for_sms')]);
  harness.api.getOrder.mockRejectedValue(new Sms4SatsHttpError(404, 'NOT_FOUND'));
  await act(async () => jest.advanceTimersByTimeAsync(5000));
  await fireEvent.press(screen.getByText(t('sms4satsArchiveOrder')));
  await act(async () => jest.advanceTimersByTimeAsync(400));
  await fireEvent.press(screen.getAllByText(t('sms4satsArchiveOrder')).at(-1)!);
  await act(settleSms);
  expect(harness.service.getState().activeOrder).toBeNull();
  expect(screen.getByText(t('sms4satsMyOrders'))).toBeTruthy();
  await act(() => spy.mock.calls.at(-1)![1]({ type: 'hardwareBackPress', timeStamp: Date.now() }));
  expect(screen.getByText(t('sms4satsCommunicationsSubtitle'))).toBeTruthy();
  await screen.unmount();
});

it('requires confirmation before deleting archived credentials and allows backing out', async () => {
  const saved = { ...order('waiting_for_sms'), archived: true };
  const screen = await open([saved]);
  await fireEvent.press(screen.getByText(t('sms4satsMyOrders')));
  const requestDelete = async () => {
    await fireEvent(screen.getByRole('button', { name: /^Telegram,/ }), 'accessibilityAction', {
      nativeEvent: { actionName: 'delete' },
    });
    await act(async () => jest.advanceTimersByTimeAsync(400));
  };
  await requestDelete();
  expect(screen.getByText(t('sms4satsDeleteArchivedOrderMessage'))).toBeTruthy();
  expect(await harness.storage.load(saved.walletId)).toHaveLength(1);
  await fireEvent.press(screen.getByText(t('cancel')));
  await act(async () => jest.advanceTimersByTimeAsync(400));
  expect(await harness.storage.load(saved.walletId)).toHaveLength(1);
  await requestDelete();
  await fireEvent.press(screen.getAllByText(t('delete')).at(-1)!);
  await act(settleSms);
  expect(await harness.storage.load(saved.walletId)).toEqual([]);
  expect(harness.api.cancelOrder).not.toHaveBeenCalled();
  expect(harness.context.payments.payLightningInvoice).not.toHaveBeenCalled();
  await screen.unmount();
});

it('only forgets unreadable history after confirmation', async () => {
  const screen = await open();
  await pluginDatabase.upsert(SMS4SATS_TABLE, { order_id: 'unreadable', wallet_id: 'wallet-a' }, [
    'order_id',
  ]);
  await act(async () => harness.service.retryStorage());
  await fireEvent.press(screen.getByText(t('sms4satsForgetUnreadableOrders')));
  await act(async () => jest.advanceTimersByTimeAsync(400));
  expect(screen.getByText(t('sms4satsForgetUnreadableOrdersMessage'))).toBeTruthy();
  expect(harness.service.getState().storageRecoveryRequired).toBe(true);
  await fireEvent.press(screen.getAllByText(t('sms4satsForgetUnreadableOrders')).at(-1)!);
  await act(settleSms);
  expect(harness.service.getState().storageRecoveryRequired).toBe(false);
  expect(harness.api.createOrder).not.toHaveBeenCalled();
  expect(harness.api.cancelOrder).not.toHaveBeenCalled();
  await screen.unmount();
});
