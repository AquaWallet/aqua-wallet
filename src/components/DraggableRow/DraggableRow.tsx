import React from 'react';
import { Animated, StyleSheet } from 'react-native';
import { useAquaTheme } from '../../theme/theme';

const DRAG_Z_INDEX = 1;

export interface DraggableRowProps {
  pos: Animated.Value;
  itemHeight: number;
  isDragging: boolean;
  children: React.ReactNode;
}

export const DraggableRow: React.FC<DraggableRowProps> = ({
  pos,
  itemHeight,
  isDragging,
  children,
}) => {
  const { theme } = useAquaTheme();

  return (
    <Animated.View
      style={[
        styles.row,
        { height: itemHeight, transform: [{ translateY: pos }] },
        isDragging && [styles.dragShadow, { shadowColor: theme.boxShadow.shadowColor }],
      ]}
    >
      {children}
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  row: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  dragShadow: {
    zIndex: DRAG_Z_INDEX,
    elevation: 8,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
  },
});
