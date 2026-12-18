const KEYBOARD_TOP_GAP = 16;

export type BottomSheetKeyboardAvoidance = 'shift' | 'padding';

export interface BottomSheetKeyboardLayoutInput {
  viewportHeight: number;
  keyboardHeight: number;
  avoidance: BottomSheetKeyboardAvoidance;
  topInset: number;
  topGap?: number;
}

export interface BottomSheetKeyboardLayout {
  keyboardOverlap: number;
  maxHeight: number;
}

export function getBottomSheetKeyboardLayout({
  viewportHeight,
  keyboardHeight,
  avoidance,
  topInset,
  topGap = KEYBOARD_TOP_GAP,
}: BottomSheetKeyboardLayoutInput): BottomSheetKeyboardLayout {
  // Don't trust the OS to resize the viewport for the keyboard (unreliable on Android).
  const keyboardOverlap = Math.max(0, keyboardHeight);

  const roomTakenByKeyboard = avoidance === 'shift' ? keyboardOverlap : 0;
  const maxHeight = Math.max(0, viewportHeight - roomTakenByKeyboard - topInset - topGap);

  return { keyboardOverlap, maxHeight };
}
