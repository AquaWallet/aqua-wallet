import React, { useMemo } from 'react';
import { rankSearchItem } from '../../../../components/SearchableList/searchItems';
import { useTranslation } from '../../../../services';
import regions from '../../../../../assets/regions.json';
import type { Sms4SatsCountry } from '../../types';
import { Sms4SatsPicker } from './Sms4SatsPicker';

interface Props {
  visible: boolean;
  countries: Sms4SatsCountry[];
  selected: Sms4SatsCountry | null;
  onClose: () => void;
  onSelect: (country: Sms4SatsCountry) => void;
}
export const CountryPickerSheet: React.FC<Props> = ({
  visible,
  countries,
  selected,
  onClose,
  onSelect,
}) => {
  const { t } = useTranslation();
  const items = useMemo(
    () =>
      countries.map(country => {
        const name = country.name.trim().toLowerCase();
        const exact = regions.find(region => region.name.toLowerCase() === name);
        const matches = exact
          ? [exact]
          : regions.filter(
              region =>
                rankSearchItem(region, name) === 0 ||
                rankSearchItem(country, region.name.toLowerCase()) === 0,
            );
        return {
          id: country.id,
          name: country.id === 'auto' ? t('sms4satsAutoSelect') : country.name,
          iso: country.id !== 'auto' && matches.length === 1 ? matches[0].iso : undefined,
        };
      }),
    [countries, t],
  );
  return (
    <Sms4SatsPicker
      visible={visible}
      title={t('sms4satsSelectCountry')}
      hint={t('sms4satsSearchCountry')}
      selectedId={selected?.id}
      onClose={onClose}
      items={items}
      onSelect={id => {
        const country = countries.find(item => item.id === id);
        if (country) onSelect(country);
      }}
    />
  );
};
