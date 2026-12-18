import React from 'react';
import { useTranslation } from '../../../../services';
import type { Sms4SatsService } from '../../types';
import { Sms4SatsPicker } from './Sms4SatsPicker';

interface Props {
  visible: boolean;
  services: Sms4SatsService[];
  selected: Sms4SatsService | null;
  onClose: () => void;
  onSelect: (service: Sms4SatsService) => void;
}
export const ServicePickerSheet: React.FC<Props> = ({
  visible,
  services,
  selected,
  onClose,
  onSelect,
}) => {
  const { t } = useTranslation();
  return (
    <Sms4SatsPicker
      visible={visible}
      title={t('sms4satsSelectService')}
      hint={t('sms4satsSearchService')}
      selectedId={selected?.code}
      onClose={onClose}
      items={services.map(service => ({
        id: service.code,
        name: service.name,
        searchCode: service.code,
      }))}
      onSelect={id => {
        const service = services.find(item => item.code === id);
        if (service) onSelect(service);
      }}
    />
  );
};
