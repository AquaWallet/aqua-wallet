import { createContext, useContext } from 'react';
import type { AppSheet } from './appSheets';

// Kept apart from AppSheetProvider: its UI imports would put the components and services barrels
// behind `contexts/index.ts`, and modules those reach import that barrel back.

export interface ShowOptions {
  /** Navigation that leads to where the sheet belongs; the sheet opens once it has settled. */
  after?: () => void;
}

export interface ScreenTransition {
  routeKey: string;
  phase: 'start' | 'end';
  closing: boolean;
}

export interface AppSheetContextValue {
  show: (sheet: AppSheet, options?: ShowOptions) => void;
  /** No app sheet is on screen, closing, or waiting to open. */
  isIdle: boolean;
}

export type ReportTransition = (transition: ScreenTransition) => void;

export const AppSheetContext = createContext<AppSheetContextValue | undefined>(undefined);
// Separate and never changing, so the navigator that reports does not re-render with the sheets.
export const TransitionReporterContext = createContext<ReportTransition | undefined>(undefined);

export const useAppSheets = (): AppSheetContextValue => {
  const context = useContext(AppSheetContext);
  if (!context) {
    throw new Error('useAppSheets must be used within AppSheetProvider');
  }
  return context;
};

export const useReportTransition = (): ReportTransition => {
  const reportTransition = useContext(TransitionReporterContext);
  if (!reportTransition) {
    throw new Error('useReportTransition must be used within AppSheetProvider');
  }
  return reportTransition;
};
