import { useRef, useState, useCallback, useEffect } from 'react';
import { Animated, Easing, PanResponder, type GestureResponderHandlers } from 'react-native';

const DEFAULT_SHIFT_DURATION = 200;
const DEFAULT_SETTLE_DURATION = 140;

interface UseAnimatedDraggableListOptions<T extends { id: string }> {
  items: T[];
  itemHeight: number;
  slotByItemId: Record<string, number>;
  onRelease: (orderedItems: T[]) => void;
  shiftDuration?: number;
  settleDuration?: number;
}

interface UseAnimatedDraggableListResult {
  draggingItemId: string | null;
  ensurePos: (itemId: string, slot: number) => Animated.Value;
  onDragStart: (itemId: string) => void;
  onDragMove: (dy: number) => void;
  onDragRelease: () => void;
}

export function useAnimatedDraggableList<T extends { id: string }>({
  items,
  itemHeight,
  slotByItemId,
  onRelease,
  shiftDuration = DEFAULT_SHIFT_DURATION,
  settleDuration = DEFAULT_SETTLE_DURATION,
}: UseAnimatedDraggableListOptions<T>): UseAnimatedDraggableListResult {
  const itemPosRef = useRef<Record<string, Animated.Value>>({});
  const slotsRef = useRef<Record<string, number>>({});
  const currentOrderRef = useRef<string[]>([]);

  const [draggingItemId, setDraggingItemId] = useState<string | null>(null);
  const draggingItemIdRef = useRef<string | null>(null);
  const draggingStartSlotRef = useRef<number | null>(null);
  const hoverSlotRef = useRef<number | null>(null);

  const hasDraggedRef = useRef(false);
  const itemHeightRef = useRef(itemHeight);

  const itemsRef = useRef(items);
  itemsRef.current = items;

  const onReleaseRef = useRef(onRelease);
  onReleaseRef.current = onRelease;

  const ensurePos = useCallback(
    (itemId: string, slot: number): Animated.Value => {
      if (!itemPosRef.current[itemId]) {
        itemPosRef.current[itemId] = new Animated.Value(slot * itemHeight);
        slotsRef.current[itemId] = slot;
      }
      return itemPosRef.current[itemId];
    },
    [itemHeight],
  );

  useEffect(() => {
    if (draggingItemIdRef.current !== null) return;

    const didItemHeightChange = itemHeightRef.current !== itemHeight;
    itemHeightRef.current = itemHeight;

    const animate = hasDraggedRef.current && !didItemHeightChange;

    Object.entries(slotByItemId).forEach(([itemId, slot]) => {
      const prevSlot = slotsRef.current[itemId];
      if (prevSlot === undefined) return;
      if (prevSlot === slot && !didItemHeightChange) return;

      slotsRef.current[itemId] = slot;
      const pos = itemPosRef.current[itemId];
      if (!pos) return;
      if (animate) {
        Animated.timing(pos, {
          toValue: slot * itemHeight,
          duration: shiftDuration,
          useNativeDriver: true,
        }).start();
      } else {
        pos.setValue(slot * itemHeight);
      }
    });
  }, [slotByItemId, itemHeight, shiftDuration]);

  const onDragStart = useCallback((itemId: string) => {
    hasDraggedRef.current = true;
    const startSlot = slotsRef.current[itemId] ?? 0;
    draggingItemIdRef.current = itemId;
    draggingStartSlotRef.current = startSlot;
    hoverSlotRef.current = startSlot;

    currentOrderRef.current = [...itemsRef.current]
      .sort((a, b) => (slotsRef.current[a.id] ?? 0) - (slotsRef.current[b.id] ?? 0))
      .map(a => a.id);

    itemPosRef.current[itemId]?.stopAnimation();

    setDraggingItemId(itemId);
  }, []);

  const onDragMove = useCallback(
    (dy: number) => {
      const draggedId = draggingItemIdRef.current;
      const startSlot = draggingStartSlotRef.current;
      if (draggedId === null || startSlot === null) return;

      const total = itemsRef.current.length;
      // Clamped to the list's own bounds so the row stays visible instead of sliding
      // past the container's edge, where overflow: 'hidden' would clip it from view.
      const newPos = Math.max(0, Math.min((total - 1) * itemHeight, startSlot * itemHeight + dy));
      itemPosRef.current[draggedId]?.setValue(newPos);

      const newHoverSlot = Math.max(0, Math.min(total - 1, Math.round(newPos / itemHeight)));
      if (newHoverSlot === hoverSlotRef.current) return;

      hoverSlotRef.current = newHoverSlot;

      const order = [...currentOrderRef.current];
      const fromIdx = order.indexOf(draggedId);
      if (fromIdx === -1) return;
      order.splice(fromIdx, 1);
      order.splice(newHoverSlot, 0, draggedId);
      currentOrderRef.current = order;

      order.forEach((id, slot) => {
        if (id === draggedId) return;
        if (slotsRef.current[id] === slot) return;
        slotsRef.current[id] = slot;
        const itemPos = itemPosRef.current[id];
        if (!itemPos) return;
        Animated.timing(itemPos, {
          toValue: slot * itemHeight,
          duration: shiftDuration,
          useNativeDriver: true,
        }).start();
      });
    },
    [itemHeight, shiftDuration],
  );

  const onDragRelease = useCallback(() => {
    const draggedId = draggingItemIdRef.current;
    const hoverSlot = hoverSlotRef.current;

    draggingItemIdRef.current = null;
    draggingStartSlotRef.current = null;
    hoverSlotRef.current = null;
    setDraggingItemId(null);

    if (draggedId === null || hoverSlot === null) return;

    slotsRef.current[draggedId] = hoverSlot;
    const pos = itemPosRef.current[draggedId];
    if (pos) {
      Animated.timing(pos, {
        toValue: hoverSlot * itemHeight,
        duration: settleDuration,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    }

    const orderedItems = [...itemsRef.current].sort(
      (a, b) => (slotsRef.current[a.id] ?? 0) - (slotsRef.current[b.id] ?? 0),
    );
    onReleaseRef.current(orderedItems);
  }, [itemHeight, settleDuration]);

  return { draggingItemId, ensurePos, onDragStart, onDragMove, onDragRelease };
}

/**
 * Owns the `PanResponder` for a single draggable-list row's grab handle, wiring its gesture
 * callbacks to `useAnimatedDraggableList`'s `onDragStart`/`onDragMove`/`onDragRelease`. Reads
 * current callbacks off a ref so the `PanResponder` (created once via `useRef`) never goes stale.
 */
export function useDragHandlePanHandlers(
  itemId: string,
  onDragStart: (itemId: string) => void,
  onDragMove: (dy: number) => void,
  onDragRelease: () => void,
): GestureResponderHandlers {
  const propsRef = useRef({ itemId, onDragStart, onDragMove, onDragRelease });
  propsRef.current = { itemId, onDragStart, onDragMove, onDragRelease };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, gs) => Math.abs(gs.dy) > 5,
      // Prevent the parent ScrollView from interrupting the drag.
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        propsRef.current.onDragStart(propsRef.current.itemId);
      },
      onPanResponderMove: (_, gs) => {
        propsRef.current.onDragMove(gs.dy);
      },
      onPanResponderRelease: () => {
        propsRef.current.onDragRelease();
      },
      onPanResponderTerminate: () => {
        propsRef.current.onDragRelease();
      },
    }),
  ).current;

  return panResponder.panHandlers;
}
