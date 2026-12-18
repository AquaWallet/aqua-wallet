import React, { useRef, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  TouchableOpacity,
  View,
  type HostInstance,
} from 'react-native';
import { useTranslation } from '../../services';
import { AquaPrimitiveColors } from '../../theme/colors';
import { useAquaTheme } from '../../theme/theme';
import { AquaIcon } from '../Icon/AquaIcon';
import { AquaText } from '../Text/AquaText';

const TRIGGER_SIZE = 24;
const DROPDOWN_OFFSET = 8;
const HIT_SLOP = { top: 10, bottom: 10, left: 10, right: 10 };

export interface AquaOverflowMenuItem {
  key: string;
  label: string;
  icon?: React.ReactNode;
  onPress: () => void;
}

export interface AquaOverflowMenuProps {
  items: AquaOverflowMenuItem[];
}

export const AquaOverflowMenu: React.FC<AquaOverflowMenuProps> = ({ items }) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const triggerRef = useRef<HostInstance>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [dropdownTop, setDropdownTop] = useState(0);
  const pendingActionRef = useRef<(() => void) | null>(null);

  if (items.length === 0) {
    return null;
  }

  const open = () => {
    triggerRef.current?.measureInWindow((_x, y, _width, height) => {
      setDropdownTop(y + height + DROPDOWN_OFFSET);
      setIsOpen(true);
    });
  };

  // iOS drops a modal presented while this one is still dismissing (e.g. a confirmation sheet),
  // so there the action waits for onDismiss, which only iOS fires.
  const select = (item: AquaOverflowMenuItem) => {
    setIsOpen(false);
    if (Platform.OS === 'ios') {
      pendingActionRef.current = item.onPress;
    } else {
      item.onPress();
    }
  };

  const runPendingAction = () => {
    const action = pendingActionRef.current;
    pendingActionRef.current = null;
    action?.();
  };

  return (
    <View ref={triggerRef} collapsable={false}>
      <TouchableOpacity
        onPress={open}
        hitSlop={HIT_SLOP}
        accessibilityRole="button"
        accessibilityLabel={t('moreOptions')}
      >
        <AquaIcon.more size={TRIGGER_SIZE} color={theme.colors.textPrimary} />
      </TouchableOpacity>

      <Modal
        visible={isOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsOpen(false)}
        onDismiss={runPendingAction}
      >
        <Pressable style={styles.overlay} onPress={() => setIsOpen(false)}>
          <View
            style={[
              styles.dropdown,
              {
                backgroundColor: theme.colors.surfacePrimary,
                top: dropdownTop,
              },
            ]}
          >
            {items.map((item, index) => (
              <React.Fragment key={item.key}>
                {index > 0 ? (
                  <View
                    style={[styles.divider, { backgroundColor: theme.colors.surfaceBorderPrimary }]}
                  />
                ) : null}
                <TouchableOpacity style={styles.item} onPress={() => select(item)}>
                  {item.icon}
                  <AquaText.body1
                    text={item.label}
                    color={theme.colors.textPrimary}
                    style={item.icon ? styles.labelAfterIcon : undefined}
                  />
                </TouchableOpacity>
              </React.Fragment>
            ))}
          </View>
        </Pressable>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  dropdown: {
    position: 'absolute',
    right: 16,
    width: 240,
    borderRadius: 8,
    boxShadow: [
      {
        offsetX: 0,
        offsetY: 8,
        blurRadius: 16,
        spreadDistance: 0,
        color: AquaPrimitiveColors.shadowDropdown,
      },
    ],
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
  },
  labelAfterIcon: {
    marginLeft: 12,
  },
  divider: {
    height: 1,
  },
});
