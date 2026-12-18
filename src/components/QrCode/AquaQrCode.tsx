import React, { useMemo } from 'react';
import { StyleSheet, View, ViewStyle } from 'react-native';
import Svg, { G, Path, Rect } from 'react-native-svg';
import { create as qrCreate } from 'qrcode';
import { AquaPrimitiveColors } from '../../theme/colors';
import { AquaAssetIcon } from '../Icon/AquaAssetIcon';
import { Asset, AssetId } from '../../services';

const DEFAULT_SIZE = 220;
const DEFAULT_LOGO_SIZE = 48;
const DEFAULT_QUIET_ZONE = 8;
const ICON_PADDING = 7; // Figma box is 62 px wide. So it's 62 - 48 = 14 / 2 (sides) = 7
const DOT_RADIUS_RATIO = 0.5;
const CUTOUT_CORNER_RADIUS_RATIO = 0.45;

export interface AquaQrCodeProps {
  value: string;
  assetId?: AssetId;
  size?: number;
  logoSize?: number;
  backgroundColor?: string;
  color?: string;
  style?: ViewStyle;
}

function buildMatrix(value: string, ecl: 'M' | 'H' = 'M'): { matrix: boolean[][]; n: number } {
  const qr = qrCreate(value, { errorCorrectionLevel: ecl });
  const n = qr.modules.size;
  const data = qr.modules.data;
  const matrix = Array.from({ length: n }, (_, r) =>
    Array.from({ length: n }, (_, c) => data[r * n + c] !== 0),
  );
  return { matrix, n };
}

function isFinderZone(r: number, c: number, n: number): boolean {
  return (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
}

function circleSubpath(cx: number, cy: number, r: number): string {
  const x = (cx - r).toFixed(2);
  const y = cy.toFixed(2);
  const radius = r.toFixed(2);
  const diameter = (2 * r).toFixed(2);
  return `M${x} ${y}a${radius} ${radius} 0 1 0 ${diameter} 0a${radius} ${radius} 0 1 0 -${diameter} 0`;
}

function isInIconCutout(dx: number, dy: number, halfSize: number, cornerRadius: number): boolean {
  if (dx >= halfSize || dy >= halfSize) return false;
  const cornerX = Math.max(0, dx - (halfSize - cornerRadius));
  const cornerY = Math.max(0, dy - (halfSize - cornerRadius));
  return cornerX * cornerX + cornerY * cornerY < cornerRadius * cornerRadius;
}

export const AquaQrCode: React.FC<AquaQrCodeProps> = ({
  value,
  assetId,
  size = DEFAULT_SIZE,
  logoSize = DEFAULT_LOGO_SIZE,
  backgroundColor = AquaPrimitiveColors.white,
  color = AquaPrimitiveColors.black,
  style,
}) => {
  const asset = assetId ? Asset.fromId(assetId) : undefined;

  const svgContent = useMemo(() => {
    const hasIcon = Boolean(assetId);
    const { matrix, n } = buildMatrix(value, hasIcon ? 'H' : 'M');
    const quietZone = DEFAULT_QUIET_ZONE;
    const svgSize = size;
    const cs = (size - quietZone * 2) / n;
    const dotR = cs * DOT_RADIUS_RATIO;
    const iconBgSize = logoSize + ICON_PADDING * 2;
    const iconX = (svgSize - iconBgSize) / 2;

    let cutoutFirst = -1;
    let cutoutLast = -1;
    for (let k = 0; k < n; k++) {
      const center = quietZone + (k + 0.5) * cs;
      if (center + dotR > iconX && center - dotR < iconX + iconBgSize) {
        if (cutoutFirst < 0) cutoutFirst = k;
        cutoutLast = k;
      }
    }
    const cutoutCenter = quietZone + ((cutoutFirst + cutoutLast + 1) / 2) * cs;
    const cutoutHalfSize = ((cutoutLast - cutoutFirst + 1) * cs) / 2;
    const cutoutCornerRadius = iconBgSize * CUTOUT_CORNER_RADIUS_RATIO;

    // One <Path> for all dots: react-native-svg mounts a native node per element, and a dense QR
    // has thousands of dots.
    let dotsPath = '';
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (!matrix[r][c] || isFinderZone(r, c, n)) continue;
        const cx = quietZone + (c + 0.5) * cs;
        const cy = quietZone + (r + 0.5) * cs;
        if (
          hasIcon &&
          isInIconCutout(
            Math.abs(cx - cutoutCenter),
            Math.abs(cy - cutoutCenter),
            cutoutHalfSize,
            cutoutCornerRadius,
          )
        )
          continue;
        dotsPath += circleSubpath(cx, cy, dotR);
      }
    }

    const finderOrigins = [
      [quietZone, quietZone],
      [quietZone + (n - 7) * cs, quietZone],
      [quietZone, quietZone + (n - 7) * cs],
    ];

    const finders = finderOrigins.map(([x0, y0]) => (
      <G key={`f-${x0}-${y0}`}>
        <Rect x={x0} y={y0} width={7 * cs} height={7 * cs} rx={cs} ry={cs} fill={color} />
        <Rect
          x={x0 + cs}
          y={y0 + cs}
          width={5 * cs}
          height={5 * cs}
          rx={cs * 0.7}
          ry={cs * 0.7}
          fill={backgroundColor}
        />
        <Rect
          x={x0 + 2 * cs}
          y={y0 + 2 * cs}
          width={3 * cs}
          height={3 * cs}
          rx={cs * 0.5}
          ry={cs * 0.5}
          fill={color}
        />
      </G>
    ));

    return (
      <Svg width={svgSize} height={svgSize} viewBox={`0 0 ${svgSize} ${svgSize}`}>
        <Rect width={svgSize} height={svgSize} fill={backgroundColor} />
        <Path d={dotsPath} fill={color} />
        {finders}
      </Svg>
    );
  }, [value, size, color, backgroundColor, assetId, logoSize]);

  return (
    <View style={[styles.wrapper, style]}>
      {svgContent}
      {asset ? (
        <View style={styles.iconOverlay} pointerEvents="none">
          <AquaAssetIcon asset={asset} size={logoSize} />
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    borderRadius: 6,
    overflow: 'hidden',
    alignSelf: 'center',
  },
  iconOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
