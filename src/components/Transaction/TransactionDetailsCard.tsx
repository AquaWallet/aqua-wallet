import React from 'react';
import { StyleSheet } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { AquaDivider } from '../Divider/AquaDivider';
import { AquaSurface } from '../Surface/Surface';

interface TransactionDetailsCardProps {
  children: React.ReactNode;
  /** Divides rendered top-level children, ignoring conditional null rows. */
  divided?: boolean;
}

export const TransactionDetailsCard: React.FC<TransactionDetailsCardProps> = ({
  children,
  divided = false,
}) => {
  const { theme } = useAquaTheme();
  const rows = divided ? React.Children.toArray(children).filter(React.isValidElement) : null;

  return (
    <AquaSurface elevated={true} borderRadius={8} padding={0} style={styles.card}>
      {rows
        ? rows.map((row, index) => (
            <React.Fragment key={row.key}>
              {index > 0 && <AquaDivider color={theme.colors.surfaceBackground} />}
              {row}
            </React.Fragment>
          ))
        : children}
    </AquaSurface>
  );
};

const styles = StyleSheet.create({
  card: { overflow: 'hidden' },
});
