import type { ViewStyle } from 'react-native';
import { AquaPrimitiveColors } from './colors';

export const surfaceShadow: ViewStyle = {
  boxShadow: [
    {
      offsetX: 0,
      offsetY: 0,
      blurRadius: 8,
      spreadDistance: 0,
      color: AquaPrimitiveColors.shadow,
    },
  ],
};

export const glassSurfaceShadow: ViewStyle = {
  boxShadow: [
    {
      offsetX: 0,
      offsetY: 0,
      blurRadius: 16,
      spreadDistance: 0,
      color: AquaPrimitiveColors.shadowGlass,
    },
  ],
};
