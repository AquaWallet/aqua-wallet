import '../../kit/smsUiSetup';
import React from 'react';
import { t } from '../../../src/i18n';
import { fireEvent, render } from '@testing-library/react-native';
import { InvoiceView } from '../../../src/plugins/sms4sats/screens/views/InvoiceView';
import type { useSms4SatsOrder } from '../../../src/plugins/sms4sats/hooks/useSms4SatsOrder';
import { sms4SatsOrder as activeOrder } from '../../kit/models';

it('shows a useful payment rejection and a working exit instead of a dash and Try Again', async () => {
  const changeSelection = jest.fn();
  const order = {
    activeOrder: activeOrder(),
    feePreviewError: 'The payment minimum is 1000 sats.',
    requiredLbtcAmount: null,
    estimatedSwapFee: null,
    format: { satoshisToFiat: () => null },
    canCancelOrder: true,
  } as unknown as ReturnType<typeof useSms4SatsOrder>;
  const screen = await render(
    <InvoiceView order={order} onAddFunds={jest.fn()} onChangeSelection={changeSelection} />,
  );
  expect(screen.getByText(order.feePreviewError!)).toBeTruthy();
  expect(screen.queryByText(t('tryAgain'))).toBeNull();
  expect(screen.queryByText(t('feeOptionStandard'))).toBeNull();
  await fireEvent.press(screen.getByText(t('sms4satsChangeSelection')));
  expect(changeSelection).toHaveBeenCalledTimes(1);
});

it('renders the real slider and summary, with payment errors separate from refresh errors', async () => {
  const value = {
    activeOrder: activeOrder(),
    requiredLbtcAmount: 400,
    estimatedSwapFee: 50,
    format: { satoshisToFiat: () => null },
    hasSufficientLbtcBalance: true,
    summaryAmountDisplay: '-400',
    assetTicker: 'L-Sats',
    estimatedSwapFeeDisplay: '50 L-Sats',
    feePreviewError: null,
    failureMessage: 'Background poll failed',
    paymentError: '',
  } as unknown as ReturnType<typeof useSms4SatsOrder>;
  const screen = await render(
    <InvoiceView order={value} onAddFunds={jest.fn()} onChangeSelection={jest.fn()} />,
  );
  const layout = screen.container.queryAll(node => typeof node.props.onLayout === 'function')[0];
  await fireEvent(layout!, 'layout', { nativeEvent: { layout: { width: 300 } } });
  expect(screen.getByText(t('nativeBuysSlideToBuy'))).toBeTruthy();
  expect(screen.getByText('-400')).toBeTruthy();
  expect(screen.queryByText(value.failureMessage)).toBeNull();
  value.paymentError = t('sms4satsPriceChanged');
  await screen.rerender(
    <InvoiceView order={{ ...value }} onAddFunds={jest.fn()} onChangeSelection={jest.fn()} />,
  );

  expect(screen.getByText(value.paymentError)).toBeTruthy();
});

it('offers change selection instead of a payment slider when a fresh invoice is required', async () => {
  const changeSelection = jest.fn();
  const value = {
    activeOrder: { ...activeOrder(), paymentNeedsNewInvoice: true },
    format: { satoshisToFiat: () => null },
    canCancelOrder: true,
    feePreviewError: null,
    paymentError: '',
  } as unknown as ReturnType<typeof useSms4SatsOrder>;
  const screen = await render(
    <InvoiceView order={value} onAddFunds={jest.fn()} onChangeSelection={changeSelection} />,
  );
  expect(screen.getByText(t('sms4satsNewInvoiceRequired'))).toBeTruthy();
  expect(screen.queryByText(t('nativeBuysSlideToBuy'))).toBeNull();
  expect(screen.queryByText(t('feeOptionStandard'))).toBeNull();
  await fireEvent.press(screen.getByText(t('sms4satsChangeSelection')));
  expect(changeSelection).toHaveBeenCalledTimes(1);
});
