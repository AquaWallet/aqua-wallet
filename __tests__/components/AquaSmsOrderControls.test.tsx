import '../kit/smsUiSetup';
import React from 'react';
import { Text, View } from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { AquaCountdown } from '../../src/components/Countdown/AquaCountdown';
import { AquaSwipeableRow } from '../../src/components/SwipeableRow/AquaSwipeableRow';
import { StyleSheet } from 'react-native';

it('uses the absolute countdown deadline after background time and clamps progress', async () => {
  const start = Date.parse('2026-10-20T12:00:00Z');
  const props = { deadline: start + 1200000, startedAt: start, now: start, message: 'Waiting' };
  const screen = await render(<AquaCountdown {...props} />);
  expect(screen.getByText('20:00')).toBeTruthy();
  await screen.rerender(<AquaCountdown {...props} now={start + 193000} />);
  expect(screen.getByText('16:47')).toBeTruthy();
  await screen.rerender(<AquaCountdown {...props} now={start + 1300000} />);
  expect(screen.getByText('0:00')).toBeTruthy();
  expect(
    screen.container.queryAll(node => StyleSheet.flatten(node.props.style)?.width === '0%'),
  ).toHaveLength(1);
  await screen.rerender(<AquaCountdown {...props} now={start - 1000} />);
  expect(
    screen.container.queryAll(
      node =>
        StyleSheet.flatten(node.props.style)?.width === '100%' &&
        StyleSheet.flatten(node.props.style)?.height === '100%',
    ),
  ).toHaveLength(1);
  expect(screen.queryAllByRole('button')).toHaveLength(0);
});

it('keeps an unresolved countdown static until the server deadline arrives', async () => {
  const props = {
    deadline: null,
    startedAt: null,
    now: 1000,
    message: 'Allocating',
    showProgress: false,
  };
  const screen = await render(<AquaCountdown {...props} />);
  expect(screen.getByText('--:--')).toBeTruthy();
  await screen.rerender(<AquaCountdown {...props} pendingText="20:00" now={90000} />);
  expect(screen.getByText('20:00')).toBeTruthy();
  await screen.rerender(<AquaCountdown {...props} deadline={150000} now={90000} />);
  expect(screen.getByText('1:00')).toBeTruthy();
});

it('keeps the offscreen delete action inaccessible and prevents deletion for active orders', async () => {
  const onDelete = jest.fn();
  const screen = await render(
    <AquaSwipeableRow
      enabled={false}
      deleteLabel="Delete order"
      accessibilityLabel="Telegram"
      actionIcon={<View />}
      onDelete={onDelete}
    >
      <Text>Telegram</Text>
    </AquaSwipeableRow>,
    { wrapper: GestureHandlerRootView },
  );
  expect(screen.queryByRole('button', { name: 'Delete order' })).toBeNull();
  await fireEvent(screen.getByLabelText('Telegram'), 'accessibilityAction', {
    nativeEvent: { actionName: 'delete' },
  });
  expect(onDelete).not.toHaveBeenCalled();
});

it('lets screen readers delete without a gesture', async () => {
  const onDelete = jest.fn();
  const screen = await render(
    <AquaSwipeableRow
      deleteLabel="Delete order"
      accessibilityLabel="Telegram"
      actionIcon={<View />}
      onDelete={onDelete}
    >
      <Text>Telegram</Text>
    </AquaSwipeableRow>,
    { wrapper: GestureHandlerRootView },
  );
  await fireEvent(screen.getByLabelText('Telegram'), 'accessibilityAction', {
    nativeEvent: { actionName: 'delete' },
  });
  expect(onDelete).toHaveBeenCalledTimes(1);
});
