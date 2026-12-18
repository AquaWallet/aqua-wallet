import { useRef } from 'react';
import {
  PixelRatio,
  Platform,
  StatusBar,
  useWindowDimensions,
  type HostInstance,
} from 'react-native';
import {
  initialWindowMetrics,
  useSafeAreaFrame,
  type EdgeInsets,
} from 'react-native-safe-area-context';
import { logger } from '../../utils/logger';

const LOG_TAG = 'PriceChartModal';

const formatInsets = (i: EdgeInsets | undefined) =>
  i ? `t=${i.top} b=${i.bottom} l=${i.left} r=${i.right}` : 'none';

// Records the header's placement so a log from a device where it lands under the status bar shows why.
export function useHeaderPlacementLog(insets: EdgeInsets) {
  const headerRef = useRef<HostInstance>(null);
  const frame = useSafeAreaFrame();
  const windowSize = useWindowDimensions();

  const onHeaderBlockLayout = () => {
    headerRef.current?.measureInWindow((x, y, width, height) => {
      const details =
        `headerInWindow=(${x},${y} ${width}x${height}) insets{${formatInsets(insets)}} ` +
        `launchInsets{${formatInsets(initialWindowMetrics?.insets)}} ` +
        `safeAreaFrame=(${frame.x},${frame.y} ${frame.width}x${frame.height}) ` +
        `window=${windowSize.width}x${windowSize.height} ` +
        `statusBarHeight=${StatusBar.currentHeight ?? 'n/a'} os=${Platform.OS} ${Platform.Version}`;
      const reasons = [
        y < insets.top - 1 / PixelRatio.get() && 'header above top inset',
        // Android split screen can legitimately have a zero top inset.
        Platform.OS === 'ios' && insets.top <= 0 && 'zero top inset',
      ].filter(Boolean);
      if (reasons.length > 0) {
        logger.warn(
          LOG_TAG,
          `Header may sit under the status bar (${reasons.join(', ')}): ${details}`,
        );
      } else {
        logger.info(LOG_TAG, `Header placed: ${details}`);
      }
    });
  };

  return { headerRef, onHeaderBlockLayout };
}
