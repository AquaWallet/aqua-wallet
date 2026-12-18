import '../../kit/smsUiSetup';
import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import {
  WaitingView,
  type WaitingViewProps,
} from '../../../src/plugins/sms4sats/screens/views/WaitingView';
import { forceLTRText } from '../../../src/theme/rtl';
import { sms4SatsOrder as activeOrder } from '../../kit/models';

function waitingOrder(): WaitingViewProps['order'] {
  const active = activeOrder('waiting_for_sms');
  active.service = { code: 'go', name: 'Google,youtube,Gmail' };
  active.snapshot = {
    ...active.snapshot,
    country: '39',
    phoneNumber: '5491123456789',
    paidAt: '2026-10-27T18:00:00Z',
    expiresAt: '2026-10-27T18:20:00Z',
    cancellation: { eligible: false, availableAt: '2026-10-27T18:03:00Z' },
  };
  return {
    activeOrder: active,
    waitingData: {},
    nowMs: Date.parse('2026-10-27T18:02:59Z'),
    copyToClipboard: jest.fn(),
    amountDisplay: '1,000 L-Sats',
    amountFiatDisplay: null,
    failureMessage: '',
    canCancelOrder: false,
    isCancellingOrder: false,
    cancelOrder: jest.fn(),
  };
}

describe('SMS waiting transitions', () => {
  it('waits for payment confirmation instead of counting down the unpaid invoice deadline', async () => {
    const order = waitingOrder();
    order.activeOrder!.snapshot.status = 'pending_payment';
    const screen = await render(
      <WaitingView order={order} onDone={jest.fn()} onRetry={jest.fn()} />,
    );
    expect(screen.container.queryAll(node => /ActivityIndicator/.test(node.type))).toHaveLength(1);
    expect(screen.queryByText('Preparing countdown…')).toBeNull();
    expect(screen.queryByText('17:01')).toBeNull();
    expect(screen.getByText('20:00')).toBeTruthy();
  });

  it('shows a pending deadline, then the server countdown, then checks expiry without claiming a refund', async () => {
    const order = waitingOrder();
    order.activeOrder!.snapshot.expiresAt = null;
    const screen = await render(
      <WaitingView order={order} onDone={jest.fn()} onRetry={jest.fn()} />,
    );
    expect(screen.container.queryAll(node => /ActivityIndicator/.test(node.type))).toHaveLength(1);
    expect(screen.queryByText('Preparing countdown…')).toBeNull();
    expect(screen.queryByText('--:--')).toBeNull();
    expect(screen.getByText('20:00')).toBeTruthy();
    expect(screen.getByText(/^If no code arrives,/)).toBeTruthy();
    order.activeOrder!.snapshot.expiresAt = '2026-10-27T18:20:00Z';
    await screen.rerender(
      <WaitingView order={{ ...order }} onDone={jest.fn()} onRetry={jest.fn()} />,
    );
    expect(screen.getByText('17:01')).toBeTruthy();
    await screen.rerender(
      <WaitingView
        order={{ ...order, nowMs: Date.parse('2026-10-27T18:20:01Z') }}
        onDone={jest.fn()}
        onRetry={jest.fn()}
      />,
    );
    expect(screen.getByText('Checking order status…')).toBeTruthy();
    expect(screen.container.queryAll(node => /ActivityIndicator/.test(node.type))).toHaveLength(1);
    expect(screen.queryByText('Try Again')).toBeNull();
  });

  it('uses one loading indicator while both the number and server timing are pending', async () => {
    const order = waitingOrder();
    const snapshot = order.activeOrder!.snapshot;
    snapshot.phoneNumber = undefined;
    snapshot.expiresAt = null;
    snapshot.cancellation.availableAt = null;
    const screen = await render(
      <WaitingView order={order} onDone={jest.fn()} onRetry={jest.fn()} />,
    );
    expect(screen.getAllByText('Getting Your Number')).toHaveLength(2);
    expect(screen.container.queryAll(node => /ActivityIndicator/.test(node.type))).toHaveLength(1);
    expect(screen.queryByText('Preparing countdown…')).toBeNull();
    expect(screen.queryByText('--:--')).toBeNull();
    expect(screen.getByText('20:00')).toBeTruthy();
    order.isCancellingOrder = true;
    await screen.rerender(
      <WaitingView order={{ ...order }} onDone={jest.fn()} onRetry={jest.fn()} />,
    );
    expect(screen.container.queryAll(node => /ActivityIndicator/.test(node.type))).toHaveLength(0);
    expect(screen.getByTestId('wave-loading')).toBeTruthy();
    expect(screen.queryByText('Cancel')).toBeNull();
  });

  it('waits across the cancellation threshold until the server permits cancellation and confirms its outcome', async () => {
    const order = waitingOrder();
    const onRetry = jest.fn();
    const screen = await render(<WaitingView order={order} onDone={jest.fn()} onRetry={onRetry} />);
    expect(screen.getByText('Cancel Available in 0:01')).toBeTruthy();
    order.nowMs += 2000;
    await screen.rerender(
      <WaitingView order={{ ...order }} onDone={jest.fn()} onRetry={onRetry} />,
    );
    expect(screen.queryByText('Cancel')).toBeNull();
    expect(screen.container.queryAll(node => /ActivityIndicator/.test(node.type))).toHaveLength(0);
    expect(order.cancelOrder).not.toHaveBeenCalled();
    order.canCancelOrder = true;
    await screen.rerender(
      <WaitingView order={{ ...order }} onDone={jest.fn()} onRetry={onRetry} />,
    );
    await fireEvent.press(screen.getByText('Cancel'));
    expect(order.cancelOrder).toHaveBeenCalledTimes(1);
    order.isCancellingOrder = true;
    await screen.rerender(
      <WaitingView order={{ ...order }} onDone={jest.fn()} onRetry={onRetry} />,
    );
    expect(screen.queryByText('Cancel')).toBeNull();
    expect(screen.queryByText('Try Again')).toBeNull();
    order.activeOrder!.snapshot.status = 'cancelled';
    await screen.rerender(
      <WaitingView order={{ ...order }} onDone={jest.fn()} onRetry={onRetry} />,
    );
    expect(screen.getByText('Order cancelled')).toBeTruthy();
    expect(screen.getByText('0:00')).toBeTruthy();
    expect(screen.queryByText('Each phone number can only be used once.')).toBeNull();
    expect(screen.queryByText('No Code Received')).toBeNull();
    await fireEvent.press(screen.getByText('Try Again'));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it.each([undefined, '', '   '])(
    'shows the requested country before allocation and allocated metadata afterwards when the phone number is %s',
    async number => {
      const order = waitingOrder();
      order.activeOrder!.country = { id: '39', name: 'Argentina' };
      order.activeOrder!.snapshot.phoneNumber = number;
      order.activeOrder!.snapshot.countryName = 'Argentina';
      order.activeOrder!.snapshot.countryCallingCode = '+54';
      order.activeOrder!.snapshot.countryIsoCode = 'AR';
      const screen = await render(
        <WaitingView order={order} onDone={jest.fn()} onRetry={jest.fn()} />,
      );
      expect(screen.getByText('Service')).toBeTruthy();
      expect(screen.getByText('Country')).toBeTruthy();
      expect(screen.queryByText('Service / Country')).toBeNull();
      expect(screen.getByText('Argentina')).toBeTruthy();
      expect(screen.queryByText('Argentina (+54)')).toBeNull();
      expect(screen.queryByText('🇦🇷')).toBeNull();
      expect(screen.container.queryAll(node => node.type === 'Image')).toHaveLength(0);
      expect(screen.queryByText(forceLTRText('+54'))).toBeNull();
      expect(screen.queryByRole('button', { name: 'Copy calling code' })).toBeNull();
      order.activeOrder!.snapshot.phoneNumber = '5491123456789';
      await screen.rerender(
        <WaitingView order={{ ...order }} onDone={jest.fn()} onRetry={jest.fn()} />,
      );
      expect(screen.getByText('Argentina (+54)')).toBeTruthy();
    },
  );

  it('keeps service commas intact and the full number copyable while country metadata is pending', async () => {
    const order = waitingOrder();
    const screen = await render(
      <WaitingView order={order} onDone={jest.fn()} onRetry={jest.fn()} />,
    );
    expect(screen.getByText('Google,youtube,Gmail')).toBeTruthy();
    expect(screen.getByText('—')).toBeTruthy();
    expect(screen.queryByText('Argentina')).toBeNull();
    expect(screen.queryByText('Google,youtube,Gmail, Argentina')).toBeNull();
    await fireEvent.press(screen.getByText(forceLTRText('+5491123456789')));
    expect(order.copyToClipboard).toHaveBeenLastCalledWith('+5491123456789', expect.any(String));
    expect(screen.queryByRole('button', { name: 'Copy calling code' })).toBeNull();
  });

  it('displays and copies the entire order ID without shortening it', async () => {
    const order = waitingOrder();
    const id = '0123456789abcdef'.repeat(4);
    order.activeOrder!.orderId = id;
    const screen = await render(
      <WaitingView order={order} onDone={jest.fn()} onRetry={jest.fn()} />,
    );
    await fireEvent.press(screen.getByText(forceLTRText(id)));
    expect(order.copyToClipboard).toHaveBeenLastCalledWith(id, expect.any(String));
  });

  it('preserves a formatted international number when copying without inferring its country', async () => {
    const order = waitingOrder();
    order.activeOrder!.snapshot.phoneNumber = '+1 (202) 555-0123';
    const screen = await render(
      <WaitingView order={order} onDone={jest.fn()} onRetry={jest.fn()} />,
    );
    await fireEvent.press(screen.getByText(forceLTRText('+12025550123')));
    expect(order.copyToClipboard).toHaveBeenLastCalledWith('+12025550123', expect.any(String));
    expect(screen.getByText('—')).toBeTruthy();
  });

  it('shows separate service and country rows without a flag or calling-code copy action', async () => {
    const order = waitingOrder();
    order.activeOrder!.country = { id: '151', name: 'United States' };
    Object.assign(order.activeOrder!.snapshot, {
      countryName: 'Argentina',
      countryCallingCode: '+54',
      countryIsoCode: 'AR',
    });
    const screen = await render(
      <WaitingView order={order} onDone={jest.fn()} onRetry={jest.fn()} />,
    );
    expect(screen.getByText('Service')).toBeTruthy();
    expect(screen.getByText('Google,youtube,Gmail')).toBeTruthy();
    expect(screen.getByText('Country')).toBeTruthy();
    expect(screen.getByText('Argentina (+54)')).toBeTruthy();
    expect(screen.queryByText('United States')).toBeNull();
    expect(screen.container.queryAll(node => node.type === 'Image')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Copy calling code' })).toBeNull();
    await fireEvent.press(screen.getByText('Argentina (+54)'));
    expect(order.copyToClipboard).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText(forceLTRText('+54 91123456789')));
    expect(order.copyToClipboard).toHaveBeenLastCalledWith('+5491123456789', expect.any(String));
  });

  it.each([
    ['United States', 'US'],
    ['Canada', 'CA'],
  ])('uses the API country for %s despite its shared calling code', async (name, iso) => {
    const order = waitingOrder();
    Object.assign(order.activeOrder!.snapshot, {
      phoneNumber: '+12025550123',
      countryName: name,
      countryCallingCode: '+1',
      countryIsoCode: iso,
    });
    const screen = await render(
      <WaitingView order={order} onDone={jest.fn()} onRetry={jest.fn()} />,
    );
    expect(screen.getByText(`${name} (+1)`)).toBeTruthy();
    await fireEvent.press(screen.getByText(forceLTRText('+1 202 555 0123')));
    expect(order.copyToClipboard).toHaveBeenLastCalledWith('+12025550123', expect.any(String));
    expect(screen.container.queryAll(node => node.type === 'Image')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Copy calling code' })).toBeNull();
  });

  it('shows only the known calling code when the allocated country is unresolved', async () => {
    const order = waitingOrder();
    Object.assign(order.activeOrder!.snapshot, {
      countryName: null,
      countryCallingCode: '+1',
      countryIsoCode: null,
    });
    const screen = await render(
      <WaitingView order={order} onDone={jest.fn()} onRetry={jest.fn()} />,
    );
    expect(screen.getByText('— (+1)')).toBeTruthy();
    expect(screen.container.queryAll(node => node.type === 'Image')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Copy calling code' })).toBeNull();
  });

  it.each(['cancelling', 'release_pending', 'expiring'])(
    'keeps %s pending until the server confirms a terminal outcome',
    async status => {
      const order = waitingOrder();
      order.activeOrder!.snapshot.status = status;
      order.canCancelOrder = true;
      const screen = await render(
        <WaitingView order={order} onDone={jest.fn()} onRetry={jest.fn()} />,
      );
      expect(screen.queryByText('Cancel')).toBeNull();
      expect(screen.queryByText('Try Again')).toBeNull();
      expect(screen.queryByText('Order cancelled')).toBeNull();
      expect(screen.getByTestId('wave-loading')).toBeTruthy();
      expect(order.cancelOrder).not.toHaveBeenCalled();
    },
  );

  it('keeps a received code visible and never describes a completed order as payment release', async () => {
    const order = waitingOrder();
    order.waitingData.code = '123456';
    const screen = await render(
      <WaitingView order={order} onDone={jest.fn()} onRetry={jest.fn()} />,
    );
    expect(screen.getByText(forceLTRText('123456'))).toBeTruthy();
    expect(screen.queryByText('Cancel')).toBeNull();
    order.waitingData = {};
    order.activeOrder!.snapshot.status = 'completed';
    await screen.rerender(
      <WaitingView order={{ ...order }} onDone={jest.fn()} onRetry={jest.fn()} />,
    );
    expect(screen.queryByText(/payment release or swap recovery/)).toBeNull();
    expect(screen.getByText('Done')).toBeTruthy();
  });

  it.each(['cancelled', 'expired'])(
    'shows the order amount released after paid %s',
    async status => {
      const order = waitingOrder();
      order.activeOrder!.snapshot.status = status;
      const screen = await render(
        <WaitingView order={order} onDone={jest.fn()} onRetry={jest.fn()} />,
      );
      expect(screen.getByText('1,000 L-Sats payment released.')).toBeTruthy();
      expect(screen.getByText('0:00')).toBeTruthy();
      expect(screen.queryByText(/was refunded to your wallet/)).toBeNull();
    },
  );

  it.each(['cancelled', 'expired'])(
    'does not claim a refund for an unpaid %s order',
    async status => {
      const order = waitingOrder();
      order.activeOrder!.snapshot.status = status;
      order.activeOrder!.snapshot.paidAt = null;
      const screen = await render(
        <WaitingView order={order} onDone={jest.fn()} onRetry={jest.fn()} />,
      );
      expect(screen.queryByText(/payment released\./)).toBeNull();
    },
  );

  it.each(['cancelling', 'release_pending', 'expiring', 'failed', 'completed'])(
    'does not claim the order amount has been released for %s',
    async status => {
      const order = waitingOrder();
      order.activeOrder!.snapshot.status = status;
      const screen = await render(
        <WaitingView order={order} onDone={jest.fn()} onRetry={jest.fn()} />,
      );
      expect(screen.queryByText(/payment released\./)).toBeNull();
    },
  );
});

it('does not offer native selection of formatted phone numbers or verification codes', async () => {
  const value = waitingOrder();
  value.waitingData.code = '001234';
  const screen = await render(<WaitingView order={value} onDone={jest.fn()} onRetry={jest.fn()} />);
  expect(screen.getByText(forceLTRText('001234')).props.selectable).not.toBe(true);
  await fireEvent.press(screen.getByRole('button', { name: 'Copy' }));
  expect(value.copyToClipboard).toHaveBeenLastCalledWith('001234', expect.any(String));
});
