import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  Alert,
  Pressable,
  type Animated,
  type TextLayoutEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAquaTheme } from '../../theme/theme';
import { useAppNavigation, Routes } from '../../navigation';
import { useApp, formatFingerprint, useErrorMessage, useTranslation } from '../../services';
import type { StoredWallet } from '../../services';
import {
  useAfterTransitionOut,
  useBlockNavigation,
  useAnimatedDraggableList,
  useDragHandlePanHandlers,
} from '../../hooks';
import { logger } from '../../utils/logger';
import {
  AquaIcon,
  AquaListItem,
  AquaRadio,
  AquaButton,
  DraggableRow,
  AQUA_LIST_ITEM_SEPARATOR_HEIGHT,
} from '../../components';
import { AquaTopAppBar } from '../../components/AppBar/AquaTopAppBar';
import { WalletProcessingScreen, WalletProcessType, useWalletSwitchPhase } from '../shared';
import type { WaterFillHandle } from '../shared';

const LOG_TAG = 'StoredWalletsScreen';
// outerContainer padding 4 (×2) + innerContainer paddingVertical 12 (×2) + body1SemiBold
// line height (~19, single-line title, no icon large enough to dominate) + 1px showSeparator line.
const ITEM_HEIGHT = 52;

interface DraggableWalletItemProps {
  wallet: StoredWallet;
  index: number;
  total: number;
  isSelected: boolean;
  isDragging: boolean;
  pos: Animated.Value;
  itemHeight: number;
  onDragStart: (walletId: string) => void;
  onDragMove: (dy: number) => void;
  onDragRelease: () => void;
  onSwitch: (walletId: string) => void;
  onOpenDetails: (walletId: string) => void;
  onTitleTextLayout: (walletId: string, event: TextLayoutEvent) => void;
}

const DraggableWalletItem: React.FC<DraggableWalletItemProps> = React.memo(
  ({
    wallet,
    index,
    total,
    isSelected,
    isDragging,
    pos,
    itemHeight,
    onDragStart,
    onDragMove,
    onDragRelease,
    onSwitch,
    onOpenDetails,
    onTitleTextLayout,
  }) => {
    const { theme } = useAquaTheme();
    const panHandlers = useDragHandlePanHandlers(wallet.id, onDragStart, onDragMove, onDragRelease);

    return (
      <DraggableRow pos={pos} itemHeight={itemHeight} isDragging={isDragging}>
        <AquaListItem
          title={wallet.name}
          style={{
            minHeight: itemHeight - AQUA_LIST_ITEM_SEPARATOR_HEIGHT,
            justifyContent: 'center',
          }}
          onTitleTextLayout={event => onTitleTextLayout(wallet.id, event)}
          subtitleTrailing={formatFingerprint(wallet.id)}
          subtitleTrailingColor={theme.colors.textSecondary}
          showSeparator={index < total - 1}
          iconLeading={<AquaRadio isSelected={isSelected} size="small" />}
          iconTrailing={
            <View style={styles.trailing}>
              <Pressable
                onPress={e => {
                  e.stopPropagation();
                  onOpenDetails(wallet.id);
                }}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <AquaIcon.edit color={theme.colors.textSecondary} size={18} />
              </Pressable>
              <View {...panHandlers} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
                <AquaIcon.grab size={18} color={theme.colors.textTertiary} />
              </View>
            </View>
          }
          onTap={() => onSwitch(wallet.id)}
        />
      </DraggableRow>
    );
  },
);

export const StoredWalletsScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const {
    currentWallet,
    wallets,
    createWallet,
    generateUniqueWalletName,
    reorderWallets,
    isWalletLimitReached,
  } = useApp();
  const { t } = useTranslation();
  const { formatError } = useErrorMessage();
  const { switchPhase, runSwitch, clearSwitchPhase } = useWalletSwitchPhase();
  const [isCreating, setIsCreating] = useState(false);
  const fillRef = useRef<WaterFillHandle>(null);
  const [wrappedTitleHeights, setWrappedTitleHeights] = useState<Record<string, number>>({});
  const isSwitching = switchPhase !== null;

  const allowExit = useBlockNavigation(isCreating);
  const afterTransitionOut = useAfterTransitionOut();

  // Clear both — leftover switchPhase would render the switch dolphin in place of the list.
  const clearCreating = useCallback(() => {
    setIsCreating(false);
    clearSwitchPhase();
  }, [clearSwitchPhase]);

  const handleWalletSwitch = useCallback(
    async (walletId: string) => {
      if (walletId === currentWallet?.id) {
        logger.log(LOG_TAG, 'Wallet already selected, ignoring');
        return;
      }

      if (isSwitching) {
        logger.log(LOG_TAG, 'Already switching wallets, ignoring');
        return;
      }

      logger.log(LOG_TAG, `Switching to wallet: ${walletId}`);

      try {
        await runSwitch(walletId);

        logger.log(LOG_TAG, 'Wallet switch successful, navigating to Home');

        // Use reset() to completely unmount the navigation stack and remount Home,
        // ensuring all old event listeners are cleaned up properly
        navigation.reset({
          index: 0,
          routes: [{ name: Routes.HOME }],
        });
      } catch (error) {
        logger.error(LOG_TAG, 'Failed to switch wallet:', error);

        clearSwitchPhase();

        Alert.alert(t('storedWalletsSwitchFailed'), formatError(error), [{ text: t('ok') }]);
      }
    },
    [currentWallet?.id, isSwitching, runSwitch, clearSwitchPhase, navigation, formatError, t],
  );

  const handleOpenWalletDetails = useCallback(
    (walletId: string) => {
      navigation.navigate(Routes.WALLET_SETTINGS, { walletId });
    },
    [navigation],
  );

  const handleAddNewWallet = useCallback(async () => {
    if (isCreating || isWalletLimitReached) return;
    setIsCreating(true);
    try {
      const name = generateUniqueWalletName(t('walletDefaultName'), wallets.length + 1);
      logger.log(LOG_TAG, `Creating new wallet "${name}"...`);
      const { walletId } = await createWallet(name);
      await runSwitch(walletId);
      await fillRef.current?.finish();
      // The armed blocker must not cancel the region screen's later reset-to-Home.
      allowExit();
      // Clearing now would show the list, with the new wallet selected, under the incoming push.
      afterTransitionOut(clearCreating);
      navigation.navigate(Routes.EDIT_WALLET, {
        walletId,
        isPostCreate: true,
        prefillName: name,
      });
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to create wallet:', error);
      clearCreating();
      Alert.alert(t('error'), formatError(error), [{ text: t('ok') }]);
    }
  }, [
    isCreating,
    isWalletLimitReached,
    wallets,
    generateUniqueWalletName,
    createWallet,
    runSwitch,
    allowExit,
    afterTransitionOut,
    clearCreating,
    navigation,
    formatError,
    t,
  ]);

  const handleRestoreWallet = useCallback(() => {
    if (isWalletLimitReached) return;
    navigation.navigate(Routes.WALLET_RESTORE, { returnTo: Routes.EDIT_WALLET });
  }, [navigation, isWalletLimitReached]);

  const slotByWalletId = useMemo(() => {
    const map: Record<string, number> = {};
    wallets.forEach((w, slot) => {
      map[w.id] = slot;
    });
    return map;
  }, [wallets]);

  const persistOrder = useCallback(
    async (orderedWallets: StoredWallet[]) => {
      try {
        await reorderWallets(orderedWallets.map(w => w.id));
        logger.log(LOG_TAG, 'Wallet order persisted');
      } catch (error) {
        logger.error(LOG_TAG, 'Failed to persist wallet order', error);
      }
    },
    [reorderWallets],
  );

  const handleTitleTextLayout = useCallback((walletId: string, event: TextLayoutEvent) => {
    const [, ...wrappedLines] = event.nativeEvent.lines;
    const wrappedHeight = wrappedLines.reduce((total, line) => total + line.height, 0);
    setWrappedTitleHeights(prev =>
      prev[walletId] === wrappedHeight ? prev : { ...prev, [walletId]: wrappedHeight },
    );
  }, []);

  const itemHeight = ITEM_HEIGHT + Math.max(0, ...wallets.map(w => wrappedTitleHeights[w.id] ?? 0));

  const { draggingItemId, ensurePos, onDragStart, onDragMove, onDragRelease } =
    useAnimatedDraggableList({
      items: wallets,
      itemHeight,
      slotByItemId: slotByWalletId,
      onRelease: persistOrder,
    });

  if (isCreating) {
    return <WalletProcessingScreen type={WalletProcessType.CREATE} fillRef={fillRef} />;
  }

  if (switchPhase !== null) {
    return <WalletProcessingScreen type={WalletProcessType.SWITCH} />;
  }

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar
        title={t('storedWalletsTitle')}
        showBackButton={currentWallet !== null}
        onBackPressed={() => navigation.goBack()}
      />

      <View style={styles.content}>
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          scrollEnabled={draggingItemId === null}
        >
          <View
            style={[
              styles.walletsContainer,
              {
                backgroundColor: theme.colors.surfacePrimary,
                height: wallets.length * itemHeight,
              },
            ]}
          >
            {wallets.map((wallet, index) => {
              const slot = slotByWalletId[wallet.id] ?? 0;
              const pos = ensurePos(wallet.id, slot);
              return (
                <DraggableWalletItem
                  key={wallet.id}
                  wallet={wallet}
                  index={index}
                  total={wallets.length}
                  isSelected={wallet.id === currentWallet?.id}
                  isDragging={wallet.id === draggingItemId}
                  pos={pos}
                  itemHeight={itemHeight}
                  onDragStart={onDragStart}
                  onDragMove={onDragMove}
                  onDragRelease={onDragRelease}
                  onSwitch={handleWalletSwitch}
                  onOpenDetails={handleOpenWalletDetails}
                  onTitleTextLayout={handleTitleTextLayout}
                />
              );
            })}
          </View>
        </ScrollView>

        <View style={styles.bottomButtons}>
          <AquaButton.primary
            text={isWalletLimitReached ? t('walletLimitReached') : t('addNewWallet')}
            onPress={handleAddNewWallet}
            disabled={isWalletLimitReached}
          />
          <View style={{ height: 16 }} />
          <AquaButton.secondary
            text={t('restoreWallet')}
            onPress={handleRestoreWallet}
            disabled={isWalletLimitReached}
          />
        </View>
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flex: 1,
    paddingBottom: 16,
    paddingHorizontal: 16,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
  walletsContainer: {
    borderRadius: 8,
    overflow: 'hidden',
  },
  bottomButtons: {
    marginTop: 16,
  },
  trailing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
});
