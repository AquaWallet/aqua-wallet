import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Dimensions,
  PixelRatio,
  Platform,
  StyleSheet,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import { BlurView } from '@react-native-community/blur';
import { captureScreen, releaseCapture } from 'react-native-view-shot';
import { AquaDimmerColor } from '../../theme/colors';
import { logger } from '../../utils/logger';

const LOG_TAG = 'SheetBackdrop';

const ANDROID_BLUR_RADIUS = 12;
const ANDROID_SNAPSHOT_SCALE = PixelRatio.get() / 2;
const SNAPSHOT_FADE_DURATION = 150;

interface SheetBackdropProps {
  opacity: Animated.Value;
  onPress: () => void;
}

const useAndroidScreenSnapshot = () => {
  const [snapshot, setSnapshot] = useState<{ uri: string; width: number; height: number }>();

  useEffect(() => {
    if (Platform.OS !== 'android') {
      return;
    }
    let cancelled = false;
    let capturedUri: string | undefined;
    const { width, height } = Dimensions.get('screen');

    captureScreen({
      format: 'jpg',
      quality: 0.8,
      width: Math.round(width * ANDROID_SNAPSHOT_SCALE),
      height: Math.round(height * ANDROID_SNAPSHOT_SCALE),
    })
      .then(uri => {
        capturedUri = uri;
        if (cancelled) {
          releaseCapture(uri);
        } else {
          setSnapshot({ uri, width, height });
        }
      })
      .catch(error => logger.warn(LOG_TAG, 'Screen snapshot failed', error));

    return () => {
      cancelled = true;
      if (capturedUri) {
        releaseCapture(capturedUri);
      }
    };
  }, []);

  return snapshot;
};

export const SheetBackdrop: React.FC<SheetBackdropProps> = ({ opacity, onPress }) => {
  const snapshot = useAndroidScreenSnapshot();
  const snapshotOpacity = useRef(new Animated.Value(0)).current;

  const fadeInSnapshot = () =>
    Animated.timing(snapshotOpacity, {
      toValue: 1,
      duration: SNAPSHOT_FADE_DURATION,
      useNativeDriver: true,
    }).start();

  return (
    <TouchableWithoutFeedback onPress={onPress}>
      <Animated.View collapsable={false} style={[StyleSheet.absoluteFill, { opacity }]}>
        {Platform.OS === 'ios' && (
          <BlurView
            blurType="light"
            blurAmount={10}
            overlayColor="transparent"
            style={StyleSheet.absoluteFill}
          />
        )}
        {snapshot && (
          <Animated.Image
            source={{ uri: snapshot.uri }}
            blurRadius={ANDROID_BLUR_RADIUS}
            fadeDuration={0}
            onLoad={fadeInSnapshot}
            style={[
              styles.snapshot,
              { width: snapshot.width, height: snapshot.height, opacity: snapshotOpacity },
            ]}
          />
        )}
        <View style={styles.dimmer} />
      </Animated.View>
    </TouchableWithoutFeedback>
  );
};

const styles = StyleSheet.create({
  snapshot: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  dimmer: {
    ...StyleSheet.absoluteFill,
    backgroundColor: AquaDimmerColor,
  },
});
