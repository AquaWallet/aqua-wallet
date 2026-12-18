import React, { useState, useEffect, useRef, useCallback } from 'react';
import { View, StyleSheet } from 'react-native';
import ViewShot, { type ViewShotRef } from 'react-native-view-shot';
import { FLAG } from './flagRegistry';
import { flagCache, CAPTURE_SIZE } from './flagCache';
import { logger } from '../../utils/logger';

const LOG_TAG = 'FlagPngCapturer';

interface FlagPngCapturerProps {
  isoCodes: string[];
}

export const FlagPngCapturer: React.FC<FlagPngCapturerProps> = ({ isoCodes }) => {
  const [currentIso, setCurrentIso] = useState<string | null>(null);
  const viewShotRef = useRef<ViewShotRef>(null);
  const queueRef = useRef<string[]>([]);
  const isProcessingRef = useRef(false);
  const isMountedRef = useRef(true);

  const processNext = useCallback(async () => {
    if (!isMountedRef.current || isProcessingRef.current) return;
    isProcessingRef.current = true;

    const priorityIso = flagCache.takePriority();
    const nextIso = priorityIso ?? queueRef.current.shift();
    if (priorityIso) {
      queueRef.current = queueRef.current.filter(iso => iso !== priorityIso);
    }

    if (!nextIso) {
      logger.log(LOG_TAG, 'Completed');
      isProcessingRef.current = false;
      return;
    }

    const exists = await flagCache.exists(nextIso);
    if (exists || !FLAG[nextIso]) {
      isProcessingRef.current = false;
      setTimeout(() => processNext(), 0);
      return;
    }

    setCurrentIso(nextIso);
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    queueRef.current = [...isoCodes];
    logger.log(LOG_TAG, `Starting ${isoCodes.length} flags`);
    processNext();

    const unsubscribePriority = flagCache.subscribePriority(() => {
      processNext();
    });

    return () => {
      isMountedRef.current = false;
      unsubscribePriority();
    };
  }, []);

  const handleCapture = useCallback(async () => {
    if (!currentIso || !viewShotRef.current || !isMountedRef.current) return;

    try {
      const tempPath = await viewShotRef.current.capture?.();
      if (tempPath && isMountedRef.current) {
        await flagCache.save(currentIso, tempPath);
      }
    } catch (e) {
      logger.error(LOG_TAG, `Failed to capture ${currentIso}`, e);
    }

    if (isMountedRef.current) {
      isProcessingRef.current = false;
      setCurrentIso(null);
      setTimeout(() => processNext(), 50);
    }
  }, [currentIso, processNext]);

  useEffect(() => {
    if (!currentIso) return;
    const timer = setTimeout(handleCapture, 100);
    return () => clearTimeout(timer);
  }, [currentIso, handleCapture]);

  if (!currentIso) return null;

  const FlagSvg = FLAG[currentIso];
  if (!FlagSvg) return null;

  return (
    <View style={styles.container} pointerEvents="none">
      <ViewShot
        ref={viewShotRef}
        options={{ format: 'png', quality: 1, width: CAPTURE_SIZE, height: CAPTURE_SIZE }}
        style={styles.capture}
      >
        <FlagSvg width={CAPTURE_SIZE} height={CAPTURE_SIZE} />
      </ViewShot>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    opacity: 0,
    width: CAPTURE_SIZE,
    height: CAPTURE_SIZE,
  },
  capture: {
    width: CAPTURE_SIZE,
    height: CAPTURE_SIZE,
  },
});
