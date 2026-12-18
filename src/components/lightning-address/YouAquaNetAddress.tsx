import React from 'react';
import { View, StyleSheet } from 'react-native';
import { AquaText } from '../Text/AquaText';
import { AquaPrimitiveColors } from '../../theme/colors';

export interface YouAquaNetAddressProps {
  username: string;
  domain: string;
  usernameColor?: string;
  domainColor?: string;
}

export const YouAquaNetAddress: React.FC<YouAquaNetAddressProps> = ({
  username,
  domain,
  usernameColor = AquaPrimitiveColors.white,
  domainColor = AquaPrimitiveColors.palatinateBlue750,
}) => (
  <View style={styles.row}>
    <AquaText.h3SemiBold text={username} style={{ color: usernameColor }} />
    <AquaText.h3SemiBold text={domain} style={{ color: domainColor }} />
  </View>
);

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
  },
});
