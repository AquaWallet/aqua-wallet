import React, { useCallback } from 'react';
import { AquaListItem } from '../ListItem';
import { AquaCountryFlag } from '../CountryFlag';
import { SearchableList } from '../SearchableList/SearchableList';
import { useRegions, useTranslation } from '../../services';
import type { Region } from '../../services';

interface RegionItemProps {
  item: Region;
  renderTrailing: (region: Region) => React.ReactNode;
  onSelect: (region: Region) => void;
}

const RegionItem = React.memo<RegionItemProps>(({ item, renderTrailing, onSelect }) => {
  const handlePress = useCallback(() => onSelect(item), [item, onSelect]);

  return (
    <AquaListItem
      title={item.name}
      iconLeading={<AquaCountryFlag iso={item.iso} />}
      iconTrailing={renderTrailing(item)}
      onTap={handlePress}
    />
  );
});

export interface RegionSearchListProps {
  onSelectRegion: (region: Region) => void;
  renderItemTrailing: (region: Region) => React.ReactNode;
  selectedIso?: string;
}

export const RegionSearchList: React.FC<RegionSearchListProps> = ({
  onSelectRegion,
  renderItemTrailing,
  selectedIso,
}) => {
  const { t } = useTranslation();
  const { regions, isLoading } = useRegions();
  const renderRegionItem = useCallback(
    ({ item }: { item: Region }) => (
      <RegionItem item={item} renderTrailing={renderItemTrailing} onSelect={onSelectRegion} />
    ),
    [renderItemTrailing, onSelectRegion],
  );

  return (
    <SearchableList
      items={regions}
      isLoading={isLoading}
      hint={t('searchTitle')}
      emptyTitle={t('regionSearchEmptyTitle')}
      emptySubtitle={t('regionSearchEmptySubtitle')}
      keyExtractor={item => item.iso}
      selectedId={selectedIso}
      renderItem={renderRegionItem}
    />
  );
};
