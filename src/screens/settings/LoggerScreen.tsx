import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
// Text used for monospace JSON rendering — AquaText doesn't support monospace font
import { View, Text, StyleSheet, FlatList, TouchableOpacity, TextInput } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAquaTheme } from '../../theme/theme';
import { AquaTopAppBar, AquaIcon, AquaText } from '../../components';
import { useAppNavigation } from '../../navigation';
import { logger, type LogEntry } from '../../utils/logger';

type LogLevel = 'ALL' | 'INFO' | 'WARN' | 'ERROR' | 'DEBUG';

const LEVEL_FILTERS: LogLevel[] = ['ALL', 'INFO', 'WARN', 'ERROR', 'DEBUG'];

/** Extract JSON from a log message. Returns [textBefore, jsonString, textAfter] or null. */
function extractJson(message: string): [string, string, string] | null {
  for (let i = 0; i < message.length; i++) {
    const ch = message[i];
    if (ch !== '{' && ch !== '[') continue;

    const closing = ch === '{' ? '}' : ']';
    let depth = 0;
    let inString = false;
    let escape = false;

    for (let j = i; j < message.length; j++) {
      const c = message[j];

      if (escape) {
        escape = false;
        continue;
      }
      if (c === '\\') {
        escape = true;
        continue;
      }
      if (c === '"') {
        inString = !inString;
        continue;
      }
      if (inString) continue;

      if (c === '{' || c === '[') depth++;
      else if (c === '}' || c === ']') {
        depth--;
        if (depth === 0 && c === closing) {
          const candidate = message.slice(i, j + 1);
          try {
            JSON.parse(candidate);
            return [message.slice(0, i).trim(), candidate, message.slice(j + 1).trim()];
          } catch {
            break;
          }
        }
      }
    }
  }
  return null;
}

function prettyPrintJson(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

const LogEntryRow = React.memo(
  ({
    entry,
    colors,
    separatorColor,
    surfaceSecondary,
  }: {
    entry: LogEntry;
    colors: Record<string, string>;
    separatorColor: string;
    surfaceSecondary: string;
  }) => {
    const [jsonExpanded, setJsonExpanded] = useState(false);
    const levelColor = colors[entry.level];

    const jsonParts = useMemo(() => extractJson(entry.message), [entry.message]);
    const hasJson = jsonParts !== null;
    const textBefore = hasJson ? jsonParts[0] : entry.message;
    const prettyJson = hasJson ? prettyPrintJson(jsonParts[1]) : '';
    const textAfter = hasJson ? jsonParts[2] : '';

    const messageColor =
      entry.level === 'ERROR'
        ? levelColor
        : entry.level === 'DEBUG'
        ? colors.debug
        : colors.message;

    const fullLogLine = `[${entry.timestamp}] [${entry.level}] [${entry.context}] ${entry.message}`;

    return (
      <TouchableOpacity
        activeOpacity={0.8}
        onLongPress={() =>
          Clipboard.setString(hasJson ? `${fullLogLine}\n${prettyJson}` : fullLogLine)
        }
        style={[styles.logRow, { borderBottomColor: separatorColor }]}
      >
        <View style={styles.logMeta}>
          <AquaText.caption2
            text={entry.timestamp}
            style={{ color: colors.timestamp, fontVariant: ['tabular-nums'] }}
          />
          <View style={[styles.levelBadge, { backgroundColor: levelColor + '18' }]}>
            <AquaText.caption2
              text={entry.level}
              style={{ color: levelColor, fontWeight: '700', fontSize: 10 }}
            />
          </View>
          <AquaText.caption2
            text={entry.context}
            style={{ color: colors.context, fontWeight: '600', flex: 1 }}
            numberOfLines={1}
          />
        </View>

        {textBefore.length > 0 && (
          <AquaText.caption2 text={textBefore} style={{ color: messageColor, lineHeight: 18 }} />
        )}

        {hasJson && (
          <>
            <TouchableOpacity
              onPress={() => setJsonExpanded(prev => !prev)}
              style={styles.jsonToggle}
              activeOpacity={0.6}
            >
              <AquaText.caption2
                text={jsonExpanded ? 'Hide JSON' : 'Show JSON'}
                style={{ color: colors.jsonToggle, fontWeight: '600', fontSize: 11 }}
              />
              {jsonExpanded ? (
                <AquaIcon.chevronDown size={12} color={colors.jsonToggle} />
              ) : (
                <AquaIcon.chevronForward size={12} color={colors.jsonToggle} />
              )}
            </TouchableOpacity>
            {jsonExpanded && (
              <TouchableOpacity
                onPress={() => Clipboard.setString(prettyJson)}
                activeOpacity={0.6}
                style={[styles.jsonContainer, { backgroundColor: surfaceSecondary }]}
              >
                <Text style={[styles.jsonText, { color: messageColor }]}>{prettyJson}</Text>
              </TouchableOpacity>
            )}
            {textAfter.length > 0 && (
              <AquaText.caption2
                text={textAfter}
                style={{ color: messageColor, lineHeight: 18, marginTop: 2 }}
              />
            )}
          </>
        )}
      </TouchableOpacity>
    );
  },
);

export const LoggerScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const [logEntries, setLogEntries] = useState<LogEntry[]>(() => [...logger.getEntries()]);
  const [filter, setFilter] = useState<LogLevel>('ALL');
  const [search, setSearch] = useState('');
  const flatListRef = useRef<FlatList<LogEntry>>(null);
  const autoScrollRef = useRef(true);

  const LOG_COLORS = useMemo(
    () => ({
      INFO: '#4A90D9',
      WARN: '#E5A000',
      ERROR: '#E84855',
      DEBUG: theme.colors.textTertiary,
      timestamp: theme.colors.textTertiary,
      context: theme.colors.textSecondary,
      message: theme.colors.textPrimary,
      debug: theme.colors.textTertiary,
      jsonToggle: theme.colors.accentBrand,
    }),
    [
      theme.colors.textTertiary,
      theme.colors.textSecondary,
      theme.colors.textPrimary,
      theme.colors.accentBrand,
    ],
  );

  const separatorColor = theme.colors.surfaceBorderSecondary;

  const filteredEntries = useMemo(
    () =>
      logEntries.filter(entry => {
        if (filter !== 'ALL' && entry.level !== filter) return false;
        if (search) {
          const q = search.toLowerCase();
          return entry.message.toLowerCase().includes(q) || entry.context.toLowerCase().includes(q);
        }
        return true;
      }),
    [logEntries, filter, search],
  );

  useEffect(() => {
    const unsubscribe = logger.subscribe(() => {
      setLogEntries([...logger.getEntries()]);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!autoScrollRef.current || filteredEntries.length === 0) return;
    const timer = setTimeout(() => {
      flatListRef.current?.scrollToEnd({ animated: false });
    }, 50);
    return () => clearTimeout(timer);
  }, [filteredEntries.length]);

  const handleClear = useCallback(() => {
    logger.clearHistory();
    setLogEntries([]);
  }, []);

  const surfaceSecondary = theme.colors.surfaceSecondary;

  const renderLogEntry = useCallback(
    ({ item }: { item: LogEntry }) => (
      <LogEntryRow
        entry={item}
        colors={LOG_COLORS}
        separatorColor={separatorColor}
        surfaceSecondary={surfaceSecondary}
      />
    ),
    [LOG_COLORS, separatorColor, surfaceSecondary],
  );

  const keyExtractor = useCallback(
    (item: LogEntry, index: number) => `${item.timestamp}-${index}`,
    [],
  );

  const levelCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: logEntries.length };
    for (const entry of logEntries) {
      counts[entry.level] = (counts[entry.level] ?? 0) + 1;
    }
    return counts;
  }, [logEntries]);

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar title="Logs" onBackPressed={() => navigation.goBack()} />

      <View style={styles.searchBar}>
        <View
          style={[
            styles.searchInputContainer,
            {
              backgroundColor: theme.colors.surfacePrimary,
              borderColor: theme.colors.surfaceBorderSecondary,
            },
          ]}
        >
          <AquaIcon.search size={16} color={theme.colors.textTertiary} />
          <TextInput
            style={[styles.searchInput, { color: theme.colors.textPrimary }]}
            placeholder="Search logs..."
            placeholderTextColor={theme.colors.textTertiary}
            value={search}
            onChangeText={setSearch}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {search.length > 0 && (
            <TouchableOpacity
              onPress={() => setSearch('')}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <AquaIcon.close size={16} color={theme.colors.textTertiary} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      <View style={styles.filterRow}>
        {LEVEL_FILTERS.map(level => {
          const isActive = filter === level;
          const chipColor =
            level === 'ALL'
              ? theme.colors.textSecondary
              : LOG_COLORS[level as keyof typeof LOG_COLORS] ?? theme.colors.textSecondary;
          const count = levelCounts[level] ?? 0;

          return (
            <TouchableOpacity
              key={level}
              style={[
                styles.filterChip,
                {
                  backgroundColor: isActive ? chipColor + '18' : theme.colors.surfacePrimary,
                  borderColor: isActive ? chipColor + '40' : theme.colors.surfaceBorderSecondary,
                },
              ]}
              onPress={() => setFilter(level)}
              activeOpacity={0.7}
            >
              <AquaText.caption2
                text={`${level} ${count}`}
                style={{
                  color: isActive ? chipColor : theme.colors.textTertiary,
                  fontWeight: isActive ? '700' : '500',
                  fontSize: 11,
                }}
              />
            </TouchableOpacity>
          );
        })}

        <View style={styles.filterSpacer} />

        <TouchableOpacity
          onPress={handleClear}
          style={[
            styles.clearButton,
            { backgroundColor: LOG_COLORS.ERROR + '10', borderColor: LOG_COLORS.ERROR + '30' },
          ]}
          activeOpacity={0.7}
        >
          <AquaText.caption2
            text="Clear"
            style={{ color: LOG_COLORS.ERROR, fontWeight: '600', fontSize: 11 }}
          />
        </TouchableOpacity>
      </View>

      <View
        style={[
          styles.logsContainer,
          {
            backgroundColor: theme.colors.surfacePrimary,
            ...theme.boxShadow,
          },
        ]}
      >
        {filteredEntries.length > 0 ? (
          <FlatList
            ref={flatListRef}
            data={filteredEntries}
            renderItem={renderLogEntry}
            keyExtractor={keyExtractor}
            contentContainerStyle={styles.logsContent}
            onScrollBeginDrag={() => {
              autoScrollRef.current = false;
            }}
            onEndReached={() => {
              autoScrollRef.current = true;
            }}
            onEndReachedThreshold={0.1}
            initialNumToRender={30}
            maxToRenderPerBatch={20}
          />
        ) : (
          <View style={styles.emptyState}>
            <AquaIcon.export size={40} color={theme.colors.textTertiary} />
            <AquaText.body1
              text={search ? 'No matching logs' : 'No log entries yet'}
              style={{ color: theme.colors.textTertiary, marginTop: 12 }}
            />
            <AquaText.caption2
              text={
                search ? 'Try a different search term' : 'Logs will appear here as the app runs'
              }
              style={{ color: theme.colors.textTertiary, marginTop: 4 }}
            />
          </View>
        )}
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  searchBar: {
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 10,
  },
  searchInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 40,
    borderRadius: 10,
    paddingHorizontal: 12,
    borderWidth: 1,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    height: 40,
    padding: 0,
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 10,
    gap: 6,
  },
  filterChip: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
  },
  filterSpacer: {
    flex: 1,
  },
  clearButton: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
  },
  logsContainer: {
    flex: 1,
    marginHorizontal: 16,
    marginBottom: 16,
    borderRadius: 12,
    overflow: 'hidden',
  },
  logsContent: {
    padding: 10,
  },
  logRow: {
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  logMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 3,
  },
  levelBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  jsonToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
    paddingVertical: 2,
  },
  jsonContainer: {
    marginTop: 6,
    padding: 10,
    borderRadius: 6,
  },
  jsonText: {
    fontFamily: 'Inconsolata-Regular',
    fontSize: 11,
    lineHeight: 16,
  },
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingBottom: 40,
  },
});
