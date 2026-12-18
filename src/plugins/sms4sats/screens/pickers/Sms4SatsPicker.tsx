import React from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AquaCountryFlag,
  AquaListItem,
  AquaRadio,
  SearchableList,
  AquaTopAppBar,
} from '../../../../components';
import { useTranslation } from '../../../../services';
import { useAquaTheme } from '../../../../theme/theme';

interface Props {
  visible: boolean;
  title: string;
  hint: string;
  items: { id: string; name: string; iso?: string; searchCode?: string }[];
  selectedId?: string;
  onClose: () => void;
  onSelect: (id: string) => void;
}
export const Sms4SatsPicker: React.FC<Props> = ({
  visible,
  title,
  hint,
  items,
  selectedId,
  onClose,
  onSelect,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  return (
    <Modal statusBarTranslucent visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView
        edges={['left', 'right', 'bottom']}
        style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      >
        <AquaTopAppBar iconSize={20} title={title} onBackPressed={onClose} onClose={onClose} />
        {visible && (
          <View style={styles.content}>
            <SearchableList
              items={items}
              keyExtractor={item => item.id}
              hint={hint}
              emptyTitle={t('sms4satsSearchEmptyTitle')}
              emptySubtitle={t('sms4satsSearchEmptySubtitle')}
              selectedId={selectedId}
              surface="items"
              listStyle={{ marginTop: 24 }}
              renderItem={({ item }) => (
                <AquaListItem
                  title={item.name}
                  iconLeading={item.iso ? <AquaCountryFlag iso={item.iso} /> : undefined}
                  iconTrailing={
                    <AquaRadio
                      size="small"
                      isSelected={item.id === selectedId}
                      style={
                        item.id !== selectedId
                          ? { borderWidth: 0, backgroundColor: theme.colors.surfaceBorderSecondary }
                          : undefined
                      }
                    />
                  }
                  onTap={() => onSelect(item.id)}
                  showSeparator
                />
              )}
            />
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
};
const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { flex: 1, padding: 16 },
});
