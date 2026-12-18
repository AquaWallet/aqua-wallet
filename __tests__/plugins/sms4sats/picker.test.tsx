import '../../kit/smsUiSetup';
import React from 'react';
import RNFS from 'react-native-fs';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { CountryPickerSheet } from '../../../src/plugins/sms4sats/screens/pickers/CountryPickerSheet';
import { ServicePickerSheet } from '../../../src/plugins/sms4sats/screens/pickers/ServicePickerSheet';
import { createSmsHarness } from '../../kit/smsHarness';
import { sms4SatsOrder as order } from '../../kit/models';
import { t } from '../../../src/i18n';

it('finds services by their code as well as their display name', async () => {
  const harness = await createSmsHarness(order());
  const select = jest.fn();
  const screen = await render(
    <ServicePickerSheet
      visible
      services={[
        { code: 'tg', name: 'Telegram' },
        { code: 'go', name: 'Google' },
      ]}
      selected={null}
      onClose={jest.fn()}
      onSelect={select}
    />,
    { wrapper: harness.Wrapper },
  );
  await fireEvent.changeText(screen.getByPlaceholderText(t('sms4satsSearchService')), ' TG ');
  expect(screen.getByText('Telegram')).toBeTruthy();
  await waitFor(() => expect(screen.queryByText('Google')).toBeNull());
  await fireEvent.press(screen.getByText('Telegram'));
  expect(select).toHaveBeenCalledWith({ code: 'tg', name: 'Telegram' });
  await screen.unmount();
  harness.service.shutdown();
});

it('shows an empty result and resets the query when reopened', async () => {
  const harness = await createSmsHarness(order());
  const props = {
    services: [order().service],
    selected: null,
    onClose: jest.fn(),
    onSelect: jest.fn(),
  };
  const screen = await render(<ServicePickerSheet {...props} visible />, {
    wrapper: harness.Wrapper,
  });
  await fireEvent.changeText(
    screen.getByPlaceholderText(t('sms4satsSearchService')),
    'not-a-service',
  );
  await waitFor(() => expect(screen.getByText(t('sms4satsSearchEmptyTitle'))).toBeTruthy());
  expect(screen.queryByText('Telegram')).toBeNull();
  await screen.rerender(<ServicePickerSheet {...props} visible={false} />);
  await screen.rerender(<ServicePickerSheet {...props} visible />);
  expect(screen.getByText('Telegram')).toBeTruthy();
  await screen.unmount();
  harness.service.shutdown();
});

it('matches United States to the existing region flag and finds it by USA', async () => {
  const harness = await createSmsHarness(order());
  jest.mocked(RNFS.exists).mockResolvedValueOnce(true);
  const country = { id: '12', name: 'United States' };
  const screen = await render(
    <CountryPickerSheet
      visible
      countries={[country]}
      selected={country}
      onClose={jest.fn()}
      onSelect={jest.fn()}
    />,
    { wrapper: harness.Wrapper },
  );
  await fireEvent.changeText(screen.getByPlaceholderText(t('sms4satsSearchCountry')), 'USA');
  expect(screen.getByText('United States')).toBeTruthy();
  await waitFor(() =>
    expect(screen.container.queryAll(node => node.type === 'Image')).toHaveLength(1),
  );
  await screen.unmount();
  harness.service.shutdown();
});
