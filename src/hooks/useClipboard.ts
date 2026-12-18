import { useState, useEffect, useRef, useCallback } from 'react';
import { AppState } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import { logger } from '../utils/logger';

const LOG_TAG = 'useClipboard';

export interface UseClipboardOptions<T> {
  /** Return `{ value, display }` if the clipboard text is valid, or `null` to hide the tile. */
  validate: (text: string) => { value: T; display: string } | null;
  onPaste: (value: T) => void;
}

export interface UseClipboardResult<T> {
  clipboardValue: T | null;
  clipboardDisplay: string;
  handlePaste: () => void;
}

export function useClipboard<T>({
  validate,
  onPaste,
}: UseClipboardOptions<T>): UseClipboardResult<T> {
  const [clipboardText, setClipboardText] = useState<string | null>(null);

  const wasBackgroundedRef = useRef(false);
  const isActiveRef = useRef(true);

  const readClipboard = useCallback(async () => {
    try {
      const text = await Clipboard.getString();
      setClipboardText(text?.trim() ?? '');
    } catch (e) {
      logger.error(LOG_TAG, 'Failed to read clipboard', e);
    }
  }, []);

  useEffect(() => {
    readClipboard();

    const clipboardSubscription = Clipboard.addListener(() => {
      if (isActiveRef.current) readClipboard();
    });

    // Only refresh after a real background transition so dismissing the iOS
    // paste prompt doesn't immediately trigger another clipboard read.
    const appStateSubscription = AppState.addEventListener('change', nextState => {
      isActiveRef.current = nextState === 'active';
      if (nextState === 'background') {
        wasBackgroundedRef.current = true;
      } else if (nextState === 'active' && wasBackgroundedRef.current) {
        wasBackgroundedRef.current = false;
        readClipboard();
      }
    });

    return () => {
      clipboardSubscription.remove();
      appStateSubscription.remove();
    };
  }, [readClipboard]);

  const result = clipboardText === null ? null : validate(clipboardText);
  const clipboardValue = result ? result.value : null;

  const handlePaste = useCallback(() => {
    if (clipboardValue !== null) {
      onPaste(clipboardValue);
    }
  }, [clipboardValue, onPaste]);

  return { clipboardValue, clipboardDisplay: result ? result.display : '', handlePaste };
}
