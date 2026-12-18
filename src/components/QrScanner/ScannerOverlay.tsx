import React from 'react';
import { View, StyleSheet, useWindowDimensions } from 'react-native';
import Svg, { Defs, Rect, Mask, G, Path } from 'react-native-svg';
import { AquaDimmerColor, AquaPrimitiveColors } from '../../theme/colors';

// Matches the 32 dp side margin the close control and glass buttons also sit at, so the
// reticle scales with screen width instead of the design's absolute 311 dp (spec'd at a 375 dp frame).
export const VIEWFINDER_MARGIN = 32;
const VIEWFINDER_RADIUS = 16;
const CORNER_LENGTH = 40;
const CORNER_STROKE_WIDTH = 3;
const CORNER_RADIUS = VIEWFINDER_RADIUS;

export interface ScannerOverlayProps {
  viewfinderSize?: number;
}

export const ScannerOverlay: React.FC<ScannerOverlayProps> = ({ viewfinderSize }) => {
  const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = useWindowDimensions();
  const size = viewfinderSize ?? SCREEN_WIDTH - VIEWFINDER_MARGIN * 2;
  const centerX = SCREEN_WIDTH / 2 - size / 2;
  const centerY = SCREEN_HEIGHT / 2 - size / 2;

  // Corner positions - offset inward by half stroke width so stroke aligns with cutout edge
  const offset = CORNER_STROKE_WIDTH / 2;
  const left = centerX + offset;
  const top = centerY + offset;
  const right = centerX + size - offset;
  const bottom = centerY + size - offset;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg width={SCREEN_WIDTH} height={SCREEN_HEIGHT}>
        <Defs>
          <Mask id="mask">
            {/* White background (visible area) */}
            <Rect
              x="0"
              y="0"
              width={SCREEN_WIDTH}
              height={SCREEN_HEIGHT}
              fill={AquaPrimitiveColors.white}
            />
            {/* Black cutout (transparent area) */}
            <Rect
              x={centerX}
              y={centerY}
              width={size}
              height={size}
              rx={VIEWFINDER_RADIUS}
              ry={VIEWFINDER_RADIUS}
              fill={AquaPrimitiveColors.black}
            />
          </Mask>
        </Defs>

        <G mask="url(#mask)">
          <Rect x="0" y="0" width={SCREEN_WIDTH} height={SCREEN_HEIGHT} fill={AquaDimmerColor} />
        </G>

        <Path
          d={`M ${left} ${top + CORNER_LENGTH}
              L ${left} ${top + CORNER_RADIUS}
              Q ${left} ${top} ${left + CORNER_RADIUS} ${top}
              L ${left + CORNER_LENGTH} ${top}`}
          stroke={AquaPrimitiveColors.white}
          strokeWidth={CORNER_STROKE_WIDTH}
          strokeLinecap="round"
          fill="none"
        />

        <Path
          d={`M ${right - CORNER_LENGTH} ${top}
              L ${right - CORNER_RADIUS} ${top}
              Q ${right} ${top} ${right} ${top + CORNER_RADIUS}
              L ${right} ${top + CORNER_LENGTH}`}
          stroke={AquaPrimitiveColors.white}
          strokeWidth={CORNER_STROKE_WIDTH}
          strokeLinecap="round"
          fill="none"
        />

        <Path
          d={`M ${left} ${bottom - CORNER_LENGTH}
              L ${left} ${bottom - CORNER_RADIUS}
              Q ${left} ${bottom} ${left + CORNER_RADIUS} ${bottom}
              L ${left + CORNER_LENGTH} ${bottom}`}
          stroke={AquaPrimitiveColors.white}
          strokeWidth={CORNER_STROKE_WIDTH}
          strokeLinecap="round"
          fill="none"
        />

        <Path
          d={`M ${right - CORNER_LENGTH} ${bottom}
              L ${right - CORNER_RADIUS} ${bottom}
              Q ${right} ${bottom} ${right} ${bottom - CORNER_RADIUS}
              L ${right} ${bottom - CORNER_LENGTH}`}
          stroke={AquaPrimitiveColors.white}
          strokeWidth={CORNER_STROKE_WIDTH}
          strokeLinecap="round"
          fill="none"
        />
      </Svg>
    </View>
  );
};
