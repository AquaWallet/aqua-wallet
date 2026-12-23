import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  View,
  type ListRenderItem,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { AquaSearchField } from '../SearchField/AquaSearchField';
import { AquaDivider } from '../Divider';
import { AquaIcon } from '../Icon/AquaIcon';
import { EmptyListState } from '../EmptyListState/EmptyListState';
import { rankSearchItem, type SearchableItem } from './searchItems';

interface SearchableListProps<T extends SearchableItem> {
  items: T[];
  keyExtractor: (item: T) => string;
  renderItem: ListRenderItem<T>;
  hint: string;
  emptyTitle: string;
  emptySubtitle?: string;
  isLoading?: boolean;
  selectedId?: string;
  listStyle?: StyleProp<ViewStyle>;
  listContentStyle?: StyleProp<ViewStyle>;
  surface?: 'container' | 'items';
}

export function SearchableList<T extends SearchableItem>({
  items,
  keyExtractor,
  renderItem,
  hint,
  emptyTitle,
  emptySubtitle,
  isLoading = false,
  selectedId,
  listStyle,
  listContentStyle,
  surface = 'container',
}: SearchableListProps<T>): React.ReactElement {
  const { theme } = useAquaTheme();
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!query) return items;
    const starts: T[] = [];
    const contains: T[] = [];
    for (const item of items) {
      const rank = rankSearchItem(item, query);
      if (rank === 0) starts.push(item);
      else if (rank === 1) contains.push(item);
    }
    return [...starts, ...contains];
  }, [items, query]);
  return (
    <>
      <AquaSearchField hint={hint} onChanged={setSearch} />
      <View
        style={[
          styles.list,
          surface === 'container' && {
            backgroundColor: theme.colors.surfacePrimary,
            ...theme.boxShadow,
          },
          listStyle,
        ]}
      >
        {isLoading ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={theme.colors.accentBrand} />
          </View>
        ) : (
          <FlatList
            data={filtered}
            contentContainerStyle={listContentStyle}
            keyExtractor={keyExtractor}
            extraData={selectedId}
            keyboardShouldPersistTaps="handled"
            renderItem={info =>
              surface === 'container' ? (
                renderItem(info)
              ) : (
                <View
                  style={[
                    styles.item,
                    info.index === 0 && styles.first,
                    info.index === filtered.length - 1 && styles.last,
                  ]}
                >
                  {renderItem(info)}
                </View>
              )
            }
            ItemSeparatorComponent={
              surface === 'container'
                ? () => <AquaDivider color={theme.colors.surfaceBorderPrimary} />
                : undefined
            }
            ListEmptyComponent={
              <EmptyListState
                icon={<AquaIcon.search size={24} color={theme.colors.textTertiary} />}
                title={emptyTitle}
                subtitle={emptySubtitle}
              />
            }
            initialNumToRender={15}
            maxToRenderPerBatch={20}
            windowSize={11}
            showsVerticalScrollIndicator={false}
          />
        )}
      </View>
    </>
  );
}
const styles = StyleSheet.create({
  list: { flex: 1, borderRadius: 8, overflow: 'hidden' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  item: { overflow: 'hidden' },
  first: { borderTopLeftRadius: 8, borderTopRightRadius: 8 },
  last: { borderBottomLeftRadius: 8, borderBottomRightRadius: 8 },
});
