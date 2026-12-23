import React, { useCallback, useMemo } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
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
  pinnedIso?: string;
  listContentStyle?: StyleProp<ViewStyle>;
}

export const RegionSearchList: React.FC<RegionSearchListProps> = ({
  onSelectRegion,
  renderItemTrailing,
  selectedIso,
  pinnedIso,
  listContentStyle,
}) => {
  const { t } = useTranslation();
  const { regions, isLoading } = useRegions();
  const orderedRegions = useMemo(() => {
    const pinned = regions.find(region => region.iso === pinnedIso);
    return pinned ? [pinned, ...regions.filter(region => region !== pinned)] : regions;
  }, [regions, pinnedIso]);
  const renderRegionItem = useCallback(
    ({ item }: { item: Region }) => (
      <RegionItem item={item} renderTrailing={renderItemTrailing} onSelect={onSelectRegion} />
    ),
    [renderItemTrailing, onSelectRegion],
  );

  return (
    <SearchableList
      items={orderedRegions}
      isLoading={isLoading}
      hint={t('searchTitle')}
      emptyTitle={t('regionSearchEmptyTitle')}
      emptySubtitle={t('regionSearchEmptySubtitle')}
      keyExtractor={item => item.iso}
      selectedId={selectedIso}
      renderItem={renderRegionItem}
      listContentStyle={listContentStyle}
    />
  );
};
