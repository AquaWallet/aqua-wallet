import React from 'react';
import { View, StyleSheet, ViewStyle, type GestureResponderHandlers } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { AquaListItem } from '../ListItem/AquaListItem';
import { AquaAssetIcon } from '../Icon/AquaAssetIcon';
import { AquaToggle } from '../Controls/Toggle';
import { AquaIcon } from '../Icon/AquaIcon';
import { Asset } from '../../services';

export interface AquaManageAssetsItemProps {
  asset: Asset;
  title: string;
  subtitle?: string;
  logoUrl?: string;
  value: boolean;
  onChange?: (value: boolean) => void;
  toggleable?: boolean;
  iconSize?: number;
  style?: ViewStyle;
  panHandlers?: GestureResponderHandlers;
}

export const AquaManageAssetsItem: React.FC<AquaManageAssetsItemProps> = ({
  asset,
  title,
  subtitle,
  logoUrl,
  value,
  onChange,
  toggleable = true,
  iconSize = 40,
  style,
  panHandlers,
}) => {
  const { theme } = useAquaTheme();

  return (
    <AquaListItem
      title={title}
      subtitle={subtitle}
      style={style}
      iconLeading={<AquaAssetIcon asset={asset} url={logoUrl} size={iconSize} />}
      iconTrailing={
        <View style={styles.trailing}>
          {toggleable && <AquaToggle value={value} onValueChange={onChange} />}
          <View {...panHandlers} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
            <AquaIcon.grab size={18} color={theme.colors.textTertiary} />
          </View>
        </View>
      }
    />
  );
};

const styles = StyleSheet.create({
  trailing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
});
