import React from 'react';
import { Image, StyleSheet, ImageStyle, ViewStyle } from 'react-native';
import { AquaSkeleton } from '../AquaSkeleton';
import { useCachedFile } from '../../utils/useCachedFile';
import { flagCache } from './flagCache';

const DEFAULT_SIZE = 24;
const DEFAULT_RADIUS = 2;

export interface AquaCountryFlagProps {
  /** ISO country code (e.g., 'US', 'NO', 'GB') */
  iso: string;
  size?: number;
  borderRadius?: number;
  style?: ImageStyle;
}

export const AquaCountryFlag: React.FC<AquaCountryFlagProps> = React.memo(
  ({ iso, size = DEFAULT_SIZE, borderRadius = DEFAULT_RADIUS, style }) => {
    const cachedPath = useCachedFile(flagCache, iso);

    if (!cachedPath) {
      return (
        <AquaSkeleton.Box
          width={size}
          height={size}
          borderRadius={borderRadius}
          style={style as ViewStyle}
        />
      );
    }

    return (
      <Image
        source={{ uri: `file://${cachedPath}` }}
        style={[
          styles.flag,
          {
            width: size,
            height: size,
            borderRadius,
          },
          style,
        ]}
      />
    );
  },
);

const styles = StyleSheet.create({
  flag: {
    resizeMode: 'cover',
  },
});
