import React, { useEffect, useState, useRef } from 'react';
import { View, StyleSheet, Animated, Platform, TouchableOpacity } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { AquaText } from '../Text/AquaText';
import { useTranslation } from '../../services';
import { HealthStatus } from '../../services/connectivity/types';

const BLEED = 16;

// On iOS, the nudge breaks vertical centering
const LAYOUT_BLEED = Platform.select({ ios: -BLEED, default: 0 });

export interface AquaHealthCheckerProps {
  status: HealthStatus;
  showLabel?: boolean;
  onTap?: () => void;
}

const AquaHealthCheckerComponent: React.FC<AquaHealthCheckerProps> = ({
  status,
  showLabel = false,
  onTap,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const [dots, setDots] = useState('.');
  const opacity = useRef(new Animated.Value(status === HealthStatus.HEALTHY ? 0 : 1)).current;
  const previousStatusRef = useRef<HealthStatus | null>(null);
  const dotsTimerRef = useRef<NodeJS.Timeout | null>(null);
  const hideTimerRef = useRef<NodeJS.Timeout | null>(null);

  const getStatusProperties = () => {
    switch (status) {
      case HealthStatus.HEALTHY:
        return {
          color: theme.colors.accentSuccess,
          outerColor: theme.colors.accentSuccessTransparent,
          label: t('healthCheckerOnline'),
        };
      case HealthStatus.UNHEALTHY:
        return {
          color: theme.colors.accentDanger,
          outerColor: theme.colors.accentDangerTransparent,
          label: t('healthCheckerReconnecting'),
        };
    }
  };

  const { color, outerColor, label } = getStatusProperties();

  useEffect(() => {
    // Green only confirms a recovery from red; a connection that was healthy all along shows nothing.
    const isRecovery =
      previousStatusRef.current === HealthStatus.UNHEALTHY && status === HealthStatus.HEALTHY;
    const isVisible = status !== HealthStatus.HEALTHY || isRecovery;
    previousStatusRef.current = status;

    Animated.timing(opacity, {
      toValue: isVisible ? 1 : 0,
      duration: isVisible ? 200 : 300,
      useNativeDriver: true,
    }).start();

    if (dotsTimerRef.current) {
      clearInterval(dotsTimerRef.current);
      dotsTimerRef.current = null;
    }
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }

    if (status === HealthStatus.UNHEALTHY) {
      dotsTimerRef.current = setInterval(() => {
        setDots(prev => {
          if (prev === '...') return '.';
          return prev + '.';
        });
      }, 500);
    }

    if (isRecovery) {
      hideTimerRef.current = setTimeout(() => {
        Animated.timing(opacity, {
          toValue: 0,
          duration: 300,
          useNativeDriver: true,
        }).start();
      }, 5000);
    }

    return () => {
      if (dotsTimerRef.current) {
        clearInterval(dotsTimerRef.current);
      }
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
      }
    };
  }, [status, opacity]);

  const content = (
    <Animated.View style={[styles.container, { opacity }]}>
      <View style={styles.row}>
        <View style={[styles.outerCircle, { backgroundColor: outerColor }]}>
          <View style={[styles.innerCircle, { backgroundColor: color }]} />
        </View>

        {showLabel && (
          <>
            <View style={{ width: 6 }} />
            <View style={styles.labelContainer}>
              <AquaText.caption1 text={label} color={color} />
              {status === HealthStatus.UNHEALTHY && (
                <View style={styles.dotsContainer}>
                  <AquaText.caption1 text={dots} color={color} />
                </View>
              )}
            </View>
          </>
        )}
      </View>
    </Animated.View>
  );

  if (onTap) {
    return (
      <TouchableOpacity onPress={onTap} activeOpacity={0.7}>
        {content}
      </TouchableOpacity>
    );
  }

  return content;
};

export const AquaHealthChecker = {
  /**
   * Short variant - only shows the dot indicator
   */
  short: (props: Omit<AquaHealthCheckerProps, 'showLabel'>) => (
    <AquaHealthCheckerComponent {...props} showLabel={false} />
  ),

  /**
   * Long variant - shows dot indicator with label text
   */
  long: (props: Omit<AquaHealthCheckerProps, 'showLabel'>) => (
    <AquaHealthCheckerComponent {...props} showLabel={true} />
  ),
};

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 16,
    paddingVertical: BLEED,
    marginVertical: LAYOUT_BLEED,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  outerCircle: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  innerCircle: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  labelContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dotsContainer: {
    width: 30,
  },
});
