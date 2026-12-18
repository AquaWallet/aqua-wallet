/**
 * Types shared by the numpad components and the `useAmountInput` hook.
 */

import type { ReactElement } from 'react';
import type { AquaIconProps } from '../components/Icon/AquaIcon';

export type NumpadKeyType = 'number' | 'decimal' | 'backspace';

export interface NumpadKey {
  type: NumpadKeyType;
  /** Internal value (always "." for decimal, regardless of display) */
  value: string;
  /** Locale-specific separator shown for the decimal button; internal `value` stays "." */
  displayValue?: string;
}

interface NumpadLeftActionBase {
  onPress: () => void;
  /** Overrides the numpad's `enabled` for this key only. */
  enabled?: boolean;
}

export interface NumpadLabelAction extends NumpadLeftActionBase {
  label: string;
}

export interface NumpadIconAction extends NumpadLeftActionBase {
  icon: (props: AquaIconProps) => ReactElement;
  accessibilityLabel: string;
}

export type NumpadLeftAction = NumpadLabelAction | NumpadIconAction;

/** Cursor selection range, mirrors React Native's TextInput selection. */
export interface AmountInputSelection {
  start: number;
  end: number;
}
