/**
 * Logger Utility
 *
 * Centralized logging system with context-based filtering support.
 * Outputs logs with timestamps and context labels.
 * Maintains in-memory history buffer for log export.
 *
 * Usage:
 * ```typescript
 * import { logger } from '../utils/logger';
 *
 * logger.log('AppService', 'Starting initialization');
 * logger.error('NetworkService', 'Connection failed', error);
 * logger.warn('WalletService', 'Balance fetch timed out');
 * logger.debug('GdkService', 'Session created', sessionData); // dev builds only
 * ```
 *
 * Export:
 * ```typescript
 * const logText = logger.getHistory(); // all buffered entries as text
 * logger.clearHistory();               // flush the buffer
 * ```
 */

import { wordlist } from '@scure/bip39/wordlists/english.js';

const APP_START_TIME = Date.now();

const useRelativeTime = true;

// ============================================
// LOG HISTORY BUFFER
// ============================================

const MAX_HISTORY_SIZE = 5000;

export interface LogEntry {
  timestamp: string;
  level: 'INFO' | 'ERROR' | 'WARN' | 'DEBUG';
  context: string;
  message: string;
}

type LogListener = (entry: LogEntry) => void;

const history: LogEntry[] = [];
const listeners: LogListener[] = [];

function pushEntry(
  level: LogEntry['level'],
  context: string,
  message: string,
  args: unknown[] = [],
): LogEntry {
  const timestamp = formatTimestamp();
  const fullMessage = args.length > 0 ? `${message} ${args.map(argForLog).join(' ')}` : message;
  const entry: LogEntry = { timestamp, level, context, message: redactForLog(fullMessage) };
  history.push(entry);
  if (history.length > MAX_HISTORY_SIZE) {
    history.shift();
  }
  for (const listener of listeners) {
    listener(entry);
  }
  return entry;
}

// ============================================
// REDACTION
// ============================================

const REDACTED = '[redacted]';
const SECRET_KEY = /^(words|pin)$|mnemonic|seed|xprv|tprv|private_?key|passphrase|password/i;
const BIP39_WORDS: ReadonlySet<string> = new Set(wordlist);
// 11 of 12 words is already a full leak, so a partial phrase is masked too.
const MIN_PHRASE_WORDS = 8;
const PHRASE_SEPARATOR = /^[\s,"']+$/;

function argForLog(arg: unknown): string {
  if (arg === null || arg === undefined) return String(arg);
  if (typeof arg === 'string') return arg;
  if (arg instanceof Error) return errorForLog(arg);
  try {
    return JSON.stringify(arg, (key, value: unknown) => {
      if (SECRET_KEY.test(key)) return REDACTED;
      return value instanceof Error ? errorForLog(value) : value;
    });
  } catch {
    return String(arg);
  }
}

function redactForLog(text: string): string {
  const spans: [number, number][] = [];
  let runStart = 0;
  let runEnd = 0;
  let runWords = 0;
  const closeRun = () => {
    if (runWords >= MIN_PHRASE_WORDS) spans.push([runStart, runEnd]);
    runWords = 0;
  };
  const token = /[A-Za-z0-9]+/g;
  let match: RegExpExecArray | null;
  while ((match = token.exec(text))) {
    if (!BIP39_WORDS.has(match[0])) {
      closeRun();
      continue;
    }
    if (runWords > 0 && !PHRASE_SEPARATOR.test(text.slice(runEnd, match.index))) closeRun();
    if (runWords === 0) runStart = match.index;
    runEnd = match.index + match[0].length;
    runWords++;
  }
  closeRun();
  return spans.reduceRight(
    (redacted, [start, end]) => redacted.slice(0, start) + REDACTED + redacted.slice(end),
    text,
  );
}

// ============================================
// FORMATTING
// ============================================

function formatTimestamp(): string {
  const now = new Date();
  const hours = now.getHours().toString().padStart(2, '0');
  const minutes = now.getMinutes().toString().padStart(2, '0');
  const seconds = now.getSeconds().toString().padStart(2, '0');
  const milliseconds = now.getMilliseconds().toString().padStart(3, '0');
  return `${hours}:${minutes}:${seconds}.${milliseconds}`;
}

/**
 * Format relative time since app start
 * Examples: +125ms, +2.345s, +65.123s
 */
function formatRelativeTime(): string {
  const elapsed = Date.now() - APP_START_TIME;

  if (elapsed < 1000) {
    return `${elapsed}ms`;
  } else {
    const seconds = (elapsed / 1000).toFixed(3);
    return `${seconds}s`;
  }
}

function formatMessage(context: string, message: string): string {
  const timestamp = useRelativeTime ? formatRelativeTime() : formatTimestamp();
  return `[${timestamp}] [${context}] ${message}`;
}

const WEB_SCHEMES = new Set(['http:', 'https:', 'ws:', 'wss:']);
const URL_ORIGIN = /^([a-z][a-z0-9+.-]*:)(?:\/\/(?:[^/?#]*@)?([^/?#]*))?/i;

export function urlOriginForLog(url: string): string {
  const match = URL_ORIGIN.exec(url);
  if (!match) {
    return '<unrecognized url>';
  }
  const [, scheme, host] = match;
  // In `lightning://` or `aqua://` links the "host" is the invoice or LNURL itself.
  if (host === undefined || !WEB_SCHEMES.has(scheme.toLowerCase())) {
    return scheme;
  }
  return `${scheme}//${host}`;
}

/** JSON.stringify drops an Error's message, so a failure passed as an argument exports as `{}`. */
export function errorForLog(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const code = (error as { code?: unknown }).code;
  return `${error.name}: ${error.message}${code === undefined ? '' : ` (code ${String(code)})`}`;
}

// ============================================
// LOGGER
// ============================================

function write(
  level: LogEntry['level'],
  print: (line: string) => void,
  context: string,
  message: string,
  args: unknown[],
): void {
  print(formatMessage(context, pushEntry(level, context, message, args).message));
}

export const logger = {
  log: (context: string, message: string, ...args: unknown[]): void => {
    write('INFO', console.log, context, message, args);
  },

  info: (context: string, message: string, ...args: unknown[]): void => {
    logger.log(context, message, ...args);
  },

  error: (context: string, message: string, ...args: unknown[]): void => {
    write('ERROR', console.error, context, message, args);
  },

  warn: (context: string, message: string, ...args: unknown[]): void => {
    write('WARN', console.warn, context, message, args);
  },

  // Dev builds only, history included: release logs are exported for support
  debug: (context: string, message: string, ...args: unknown[]): void => {
    if (!__DEV__) return;
    write('DEBUG', console.debug, context, message, args);
  },

  getHistory: (): string => {
    if (history.length === 0) {
      return 'No log entries recorded.';
    }
    return history
      .map(entry => `[${entry.timestamp}] [${entry.level}] [${entry.context}] ${entry.message}`)
      .join('\n');
  },

  clearHistory: (): void => {
    history.length = 0;
  },

  getEntries: (): LogEntry[] => {
    return history;
  },

  subscribe: (listener: LogListener): (() => void) => {
    listeners.push(listener);
    return () => {
      const index = listeners.indexOf(listener);
      if (index !== -1) {
        listeners.splice(index, 1);
      }
    };
  },
};
