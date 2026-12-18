import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View, type HostInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import { AquaButton } from '../../components/Button/AquaButton';
import { AquaText } from '../../components/Text/AquaText';
import { AquaChip } from '../../components/Chip/Chip';
import { GiftBox, GIFT_BOX_LAYOUT_HEIGHT } from '../../components/GiftBox/GiftBox';
import { GiftDotsBackground } from '../../components/GiftBox/GiftDotsBackground';
import { GlassButton } from '../../components/QrScanner/GlassButton';
import { AquaIcon } from '../../components/Icon';
import { YouAquaNetAddress } from '../../components/lightning-address/YouAquaNetAddress';
import { AquaThemeScope, LightTheme, useAquaTheme } from '../../theme/theme';
import { AquaParagraphLineHeight } from '../../theme/typography';
import { AquaPrimitiveColors } from '../../theme/colors';
import { useAppNavigation } from '../../navigation';
import { Routes } from '../../navigation/types';
import type { RootStackParamList } from '../../navigation/types';
import {
  AQUA_NET_DOMAIN,
  AssetId,
  useAccount,
  useLightningAddress,
  useTranslation,
} from '../../services';
import { useBlockBackButton, useIsScreenVisible } from '../../hooks';
import { logger } from '../../utils/logger';

const LOG_TAG = 'LnAddressGiftScreen';

const TRANSITION_MS = 450;
const BOX_TO_ADDRESS_GAP = 24;
const CLOSE_BUTTON_SURFACE = AquaPrimitiveColors.white80;

type Phase = 'preview' | 'opened';

export const LnAddressGiftScreen: React.FC = () => (
  <AquaThemeScope theme={LightTheme}>
    <LnAddressGiftScreenContent />
  </AquaThemeScope>
);

const LnAddressGiftScreenContent: React.FC = () => {
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.LN_ADDRESS_GIFT>>();
  const isDebug = route.params?.debug === true;
  const canDismiss = route.params?.canDismiss !== false;

  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const navigation = useAppNavigation();
  const lnAddress = useLightningAddress();
  const { activateLnAddress } = useAccount();

  const [phase, setPhase] = useState<Phase>('preview');
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [debugActivated, setDebugActivated] = useState(false);
  const transition = useRef(new Animated.Value(0)).current;
  const rootRef = useRef<HostInstance>(null);
  const addressAnchorRef = useRef<HostInstance>(null);
  const [previewBoxTop, setPreviewBoxTop] = useState<number | null>(null);

  const floatAnim = useRef(new Animated.Value(0)).current;
  const floatLoopRef = useRef<Animated.CompositeAnimation | null>(null);
  const [floatOffset, setFloatOffset] = useState(0);
  const isScreenVisible = useIsScreenVisible();

  const addressOpacity = useRef(new Animated.Value(0)).current;
  const addressScale = useRef(new Animated.Value(0)).current;

  const [screenSize, setScreenSize] = useState({ width: 0, height: 0 });
  const [activationFailed, setActivationFailed] = useState(false);
  const userOpenedBoxRef = useRef(false);
  const onLayoutRafRef = useRef<number | null>(null);

  const address = lnAddress?.address ?? '';
  const atIndex = address.indexOf('@');
  const username = atIndex > 0 ? address.slice(0, atIndex) : '';
  const domain = atIndex > 0 ? address.slice(atIndex) : AQUA_NET_DOMAIN;
  const isActivated = isDebug ? debugActivated : lnAddress?.isActive ?? false;

  const openedBoxTop = screenSize.height > 0 ? (screenSize.height - GIFT_BOX_LAYOUT_HEIGHT) / 2 : 0;

  const boxAnchorTop = previewBoxTop ?? openedBoxTop;

  const boxTranslateY = useMemo(
    () =>
      transition.interpolate({
        inputRange: [0, 1],
        outputRange: [0, openedBoxTop - boxAnchorTop],
      }),
    [transition, openedBoxTop, boxAnchorTop],
  );

  useEffect(() => {
    if (
      isDebug ||
      !canDismiss || // forced gift-open flow — user must interact, never auto-redirect
      phase !== 'preview' ||
      !lnAddress?.isActive ||
      userOpenedBoxRef.current ||
      isTransitioning
    ) {
      return;
    }
    navigation.replace(Routes.RECEIVE_ASSET, { assetId: AssetId.LIGHTNING });
  }, [canDismiss, isDebug, lnAddress?.isActive, navigation, phase, isTransitioning]);

  useBlockBackButton(!canDismiss);

  useEffect(() => {
    if (phase !== 'preview' || isTransitioning || !isScreenVisible) {
      return;
    }

    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(floatAnim, {
          toValue: -2,
          duration: 600,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: false,
        }),
        Animated.timing(floatAnim, {
          toValue: 0,
          duration: 600,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: false,
        }),
        Animated.timing(floatAnim, {
          toValue: 2,
          duration: 600,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: false,
        }),
        Animated.timing(floatAnim, {
          toValue: 0,
          duration: 600,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: false,
        }),
      ]),
    );

    floatLoopRef.current = loop;
    loop.start();

    const id = floatAnim.addListener(({ value }) => setFloatOffset(value));
    return () => {
      loop.stop();
      floatAnim.setValue(0);
      floatAnim.removeListener(id);
    };
  }, [floatAnim, phase, isTransitioning, isScreenVisible]);

  useEffect(() => {
    if (phase !== 'opened') {
      return;
    }

    const timer = setTimeout(() => {
      Animated.parallel([
        Animated.timing(addressOpacity, {
          toValue: 1,
          duration: 600,
          easing: Easing.in(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(addressScale, {
          toValue: 1,
          duration: 600,
          easing: Easing.out(Easing.back(1.7)),
          useNativeDriver: true,
        }),
      ]).start();
    }, 900);

    return () => clearTimeout(timer);
  }, [phase, addressOpacity, addressScale]);

  const stopFloat = useCallback(() => {
    floatLoopRef.current?.stop();
    floatAnim.setValue(0);
    setFloatOffset(0);
  }, [floatAnim]);

  const handleExit = useCallback(() => {
    navigation.goBack();
  }, [navigation]);

  const handleOpenBox = useCallback(() => {
    if (isTransitioning) {
      return;
    }

    userOpenedBoxRef.current = true;
    stopFloat();
    setIsTransitioning(true);

    if (!isDebug) {
      activateLnAddress().catch(err => {
        logger.error(LOG_TAG, 'activate failed', err);
        setActivationFailed(true);
      });
    }

    Animated.timing(transition, {
      toValue: 1,
      duration: TRANSITION_MS,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      setIsTransitioning(false);
      if (!finished) {
        return;
      }
      if (isDebug) {
        setDebugActivated(true);
      }
      setPhase('opened');
    });
  }, [isTransitioning, stopFloat, isDebug, activateLnAddress, transition]);

  const handleOkay = useCallback(() => {
    if (isDebug) {
      navigation.goBack();
      return;
    }
    if (!isActivated) {
      setActivationFailed(false);
      activateLnAddress().catch(err => {
        logger.error(LOG_TAG, 'activate retry failed', err);
        setActivationFailed(true);
      });
      return;
    }
    navigation.replace(Routes.RECEIVE_ASSET, { assetId: AssetId.LIGHTNING });
  }, [navigation, isDebug, isActivated, activateLnAddress]);

  const measurePreviewBoxPosition = useCallback(() => {
    const root = rootRef.current;
    const anchor = addressAnchorRef.current;
    if (!root || !anchor || phase !== 'preview' || isTransitioning) {
      return;
    }

    anchor.measureLayout(
      root,
      (_x, y) => {
        setPreviewBoxTop(y - BOX_TO_ADDRESS_GAP - GIFT_BOX_LAYOUT_HEIGHT);
      },
      () => logger.warn(LOG_TAG, 'Failed to measure preview box position'),
    );
  }, [phase, isTransitioning]);

  useEffect(() => {
    if (phase !== 'preview' || isTransitioning) {
      return;
    }
    const id = requestAnimationFrame(() => measurePreviewBoxPosition());
    return () => cancelAnimationFrame(id);
  }, [phase, isTransitioning, measurePreviewBoxPosition, screenSize]);

  useEffect(() => {
    return () => {
      if (onLayoutRafRef.current !== null) cancelAnimationFrame(onLayoutRafRef.current);
    };
  }, []);

  const previewOpacity = transition.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0],
  });
  const openedOpacity = transition.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
  });

  const showPreviewControls = phase === 'preview' && !isTransitioning;
  const showOpenedControls = phase === 'opened';

  const closeButton = canDismiss ? (
    <GlassButton
      icon={<AquaIcon.close color={theme.colors.accentBrand} size={20} />}
      onPress={handleExit}
      style={{ backgroundColor: CLOSE_BUTTON_SURFACE }}
    />
  ) : null;

  return (
    <View
      ref={rootRef}
      style={styles.root}
      onLayout={e => {
        const { width, height } = e.nativeEvent.layout;
        setScreenSize({ width, height });
        if (onLayoutRafRef.current !== null) cancelAnimationFrame(onLayoutRafRef.current);
        onLayoutRafRef.current = requestAnimationFrame(() => measurePreviewBoxPosition());
      }}
    >
      <View
        style={[
          styles.fullScreen,
          styles.backgroundLayer,
          { backgroundColor: AquaPrimitiveColors.aquaBlue300 },
        ]}
      />

      {screenSize.width > 0 && (
        <View style={[styles.fullScreen, styles.backgroundLayer]}>
          <GiftDotsBackground sparse width={screenSize.width} height={screenSize.height} />
        </View>
      )}

      <Animated.View
        style={[styles.fullScreen, styles.previewLayer, { opacity: previewOpacity }]}
        pointerEvents={showPreviewControls ? 'box-none' : 'none'}
      >
        <SafeAreaView style={styles.container} edges={['top', 'left', 'right', 'bottom']}>
          <View style={styles.previewHeader}>
            {isDebug && <AquaChip.normal label={t('experimentalDebugSection')} compact />}
            {closeButton}
          </View>

          <View style={styles.previewTopSpacer} />

          <View
            style={styles.previewContent}
            pointerEvents="none"
            onLayout={() => requestAnimationFrame(() => measurePreviewBoxPosition())}
          >
            <View style={styles.previewBoxReserve} />
            <View ref={addressAnchorRef} collapsable={false}>
              <YouAquaNetAddress username={t('you')} domain={AQUA_NET_DOMAIN} />
            </View>
            <View style={{ height: theme.spacing.s }} />
            <AquaText.body1
              text={t('lightningAddressWelcomeSubtitle')}
              textAlign="center"
              color={AquaPrimitiveColors.palatinateBlue750}
              style={styles.previewSubtitle}
            />
          </View>

          <View style={styles.previewBottomSpacer} />

          <View style={styles.footer}>
            <AquaButton.primary
              text={t('lightningAddressWelcomeViewButton')}
              isInverted
              textColor={AquaPrimitiveColors.palatinateBlue750}
              onPress={handleOpenBox}
              disabled={isTransitioning}
            />
            {canDismiss && (
              <>
                <View style={styles.buttonSpacing} />
                <AquaButton.tertiary
                  text={t('notNow')}
                  isInverted
                  textColor={AquaPrimitiveColors.palatinateBlue750}
                  borderColor={AquaPrimitiveColors.palatinateBlue750}
                  onPress={handleExit}
                />
              </>
            )}
          </View>
        </SafeAreaView>
      </Animated.View>

      <Animated.View
        style={[styles.fullScreen, styles.openedControlsLayer, { opacity: openedOpacity }]}
        pointerEvents={showOpenedControls ? 'box-none' : 'none'}
      >
        <SafeAreaView style={styles.container} edges={['top', 'left', 'right', 'bottom']}>
          <View style={styles.openedHeader}>
            {isDebug && <AquaChip.normal label={t('experimentalDebugSection')} compact />}
            {closeButton}
          </View>

          <View style={styles.openedCenter} />

          <View style={styles.footer}>
            <AquaButton.primary
              text={activationFailed ? t('tryAgain') : t('okay')}
              isInverted
              onPress={handleOkay}
              isLoading={!isDebug && !isActivated && !activationFailed}
            />
            <View style={styles.buttonSpacing} />
          </View>
        </SafeAreaView>
      </Animated.View>

      {screenSize.height > 0 && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.boxLayer,
            { top: boxAnchorTop },
            { transform: [{ translateY: boxTranslateY }] },
          ]}
        >
          <GiftBox
            animated={phase === 'opened'}
            floatOffset={phase === 'preview' && !isTransitioning ? floatOffset : 0}
          />
        </Animated.View>
      )}

      {phase === 'opened' && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.fullScreen,
            styles.addressLayer,
            {
              opacity: addressOpacity,
              transform: [{ scale: addressScale }],
            },
          ]}
        >
          <View style={styles.addressOverlay}>
            <YouAquaNetAddress username={username} domain={domain} />
          </View>
        </Animated.View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: AquaPrimitiveColors.aquaBlue300,
  },
  fullScreen: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  backgroundLayer: {
    zIndex: 0,
  },
  previewLayer: {
    zIndex: 1,
  },
  openedControlsLayer: {
    zIndex: 3,
  },
  boxLayer: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 2,
    elevation: 2,
    height: GIFT_BOX_LAYOUT_HEIGHT,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  addressLayer: {
    zIndex: 4,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  container: {
    flex: 1,
    paddingHorizontal: 16,
    paddingBottom: 32,
    paddingTop: 16,
  },
  previewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
  },
  previewTopSpacer: {
    flex: 1,
  },
  previewContent: {
    alignItems: 'center',
    width: '100%',
  },
  previewBoxReserve: {
    height: GIFT_BOX_LAYOUT_HEIGHT + BOX_TO_ADDRESS_GAP,
    width: '100%',
  },
  previewSubtitle: {
    maxWidth: 300,
    lineHeight: AquaParagraphLineHeight.body1,
  },
  previewBottomSpacer: {
    flex: 1,
  },
  buttonSpacing: {
    height: 16,
  },
  openedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
    paddingVertical: 8,
  },
  openedCenter: {
    flex: 1,
  },
  addressOverlay: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: {
    width: '100%',
  },
});
