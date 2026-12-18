import '../../kit/smsUiSetup';
import React from 'react';
import { t } from '../../../src/i18n';
import { fireEvent, render } from '@testing-library/react-native';
import { SelectionView } from '../../../src/plugins/sms4sats/screens/views/SelectionView';
import type { useSms4SatsOrder } from '../../../src/plugins/sms4sats/hooks/useSms4SatsOrder';

it('shows a quote error without requiring a manual retry or creating an order', async () => {
  const refreshSelection = jest.fn();
  const create = jest.fn();
  const order = {
    orders: [],
    countries: [{ id: 'auto', name: 'Auto-select' }],
    services: [{ code: 'lf', name: 'TikTok/Douyin' }],
    selectedCountry: { id: 'auto', name: 'Auto-select' },
    selectedService: { code: 'lf', name: 'TikTok/Douyin' },
    quotedPriceSats: null,
    priceLoadFailed: true,
    priceError: 'Pricing is temporarily unavailable. Please try again.',
    canCreateOrder: false,
    lbtcBalance: 1000,
    refreshSelection,
  } as unknown as ReturnType<typeof useSms4SatsOrder>;
  const screen = await render(
    <SelectionView
      order={order}
      onCreate={create}
      onAddFunds={jest.fn()}
      onPickCountry={jest.fn()}
      onPickService={jest.fn()}
    />,
  );
  expect(screen.getByText(order.priceError!)).toBeTruthy();
  expect(screen.queryByText(t('tryAgain'))).toBeNull();
  expect(refreshSelection).not.toHaveBeenCalled();
  expect(create).not.toHaveBeenCalled();
});

it.each([false, true])(
  'renders real picker rows and respects checkout locking (%s)',
  async locked => {
    const pickCountry = jest.fn();
    const pickService = jest.fn();
    const value = {
      orders: [],
      countries: [{ id: 'auto', name: 'Auto-select' }],
      services: [{ code: 'tg', name: 'Telegram' }],
      selectedCountry: { id: 'auto', name: 'Auto-select' },
      selectedService: { code: 'tg', name: 'Telegram' },
      quotedPriceSats: 1000,
      lbtcBalance: 1050,
      hasPendingCheckout: locked,
      canCreateOrder: true,
      pricePreviewDisplay: '1,000 L-Sats',
      pricePreviewFiatDisplay: null,
    } as unknown as ReturnType<typeof useSms4SatsOrder>;
    const screen = await render(
      <SelectionView
        order={value}
        onCreate={jest.fn()}
        onAddFunds={jest.fn()}
        onPickCountry={pickCountry}
        onPickService={pickService}
      />,
    );
    await fireEvent.press(screen.getByText(t('country')));
    await fireEvent.press(screen.getByText(t('service')));
    expect(pickCountry).toHaveBeenCalledTimes(locked ? 0 : 1);
    expect(pickService).toHaveBeenCalledTimes(locked ? 0 : 1);
    expect(screen.getByText(t('sms4satsFeesExtra'))).toBeTruthy();
  },
);
