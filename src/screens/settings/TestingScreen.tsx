import React, { useState, useCallback } from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAquaTheme } from '../../theme/theme';
import { AquaTopAppBar, AquaButton, AquaText, AquaCard } from '../../components';
import { useAppNavigation } from '../../navigation';
import { useUtils, Asset, AssetId, DisplayUnit, CurrencyCode } from '../../services';
import { logger } from '../../utils/logger';

const LOG_TAG = 'TestingScreen';

interface TestResult {
  name: string;
  input: string;
  expected: string;
  actual: string;
  passed: boolean;
}

export const TestingScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { parse, displayUnit, currency } = useUtils();

  const [results, setResults] = useState<TestResult[]>([]);

  const runParseTests = useCallback(() => {
    const testResults: TestResult[] = [];

    const btcAsset = Asset.fromId(AssetId.BTC);
    const usdtAsset = Asset.fromId(AssetId.USDT_LIQUID);

    logger.log(LOG_TAG, '=== Running Parse Utilities Tests ===');
    logger.log(LOG_TAG, `Current displayUnit: ${displayUnit}, currency: ${currency}`);

    const clean1 = parse.cleanAmountString('1,234.56', CurrencyCode.USD);
    testResults.push({
      name: 'cleanAmount USD format',
      input: '"1,234.56" (USD)',
      expected: '1234.56',
      actual: clean1,
      passed: clean1 === '1234.56',
    });

    const clean2 = parse.cleanAmountString('1.234,56', CurrencyCode.EUR);
    testResults.push({
      name: 'cleanAmount EUR format',
      input: '"1.234,56" (EUR)',
      expected: '1234.56',
      actual: clean2,
      passed: clean2 === '1234.56',
    });

    const clean3 = parse.cleanAmountString('0.12 345 678', CurrencyCode.USD);
    testResults.push({
      name: 'cleanAmount with spaces',
      input: '"0.12 345 678"',
      expected: '0.12345678',
      actual: clean3,
      passed: clean3 === '0.12345678',
    });

    const sats1 = parse.toSmallestUnit('0.001', btcAsset, DisplayUnit.BTC, CurrencyCode.USD);
    testResults.push({
      name: 'parse BTC → sats (BTC unit)',
      input: '"0.001" BTC',
      expected: '100000 sats',
      actual: `${sats1} sats`,
      passed: sats1 === 100000,
    });

    const sats2 = parse.toSmallestUnit('100,000', btcAsset, DisplayUnit.Sats, CurrencyCode.USD);
    testResults.push({
      name: 'parse BTC → sats (Sats unit)',
      input: '"100000" sats',
      expected: '100000 sats',
      actual: `${sats2} sats`,
      passed: sats2 === 100000,
    });

    const sats3 = parse.toSmallestUnit('1000.00', btcAsset, DisplayUnit.Bits, CurrencyCode.USD);
    testResults.push({
      name: 'parse BTC → sats (Bits unit)',
      input: '"1000" bits',
      expected: '100000 sats',
      actual: `${sats3} sats`,
      passed: sats3 === 100000,
    });

    const usdt1 = parse.toSmallestUnit('1.5', usdtAsset, DisplayUnit.BTC, CurrencyCode.USD);
    // USDT has precision 8, so 1.5 * 10^8 = 150000000
    testResults.push({
      name: 'parse USDT → smallest unit',
      input: '"1.5" USDT',
      expected: '150000000',
      actual: `${usdt1}`,
      passed: usdt1 === 150000000,
    });

    const prec1 = parse.getInputPrecision(btcAsset, DisplayUnit.BTC);
    testResults.push({
      name: 'getInputPrecision (BTC unit)',
      input: 'BTC asset, BTC unit',
      expected: '8',
      actual: `${prec1}`,
      passed: prec1 === 8,
    });

    const prec2 = parse.getInputPrecision(btcAsset, DisplayUnit.Sats);
    testResults.push({
      name: 'getInputPrecision (Sats unit)',
      input: 'BTC asset, Sats unit',
      expected: '0',
      actual: `${prec2}`,
      passed: prec2 === 0,
    });

    const prec3 = parse.getInputPrecision(btcAsset, DisplayUnit.Bits);
    testResults.push({
      name: 'getInputPrecision (Bits unit)',
      input: 'BTC asset, Bits unit',
      expected: '2',
      actual: `${prec3}`,
      passed: prec3 === 2,
    });

    const clean4 = parse.cleanAmountString('1,50', CurrencyCode.USD);
    testResults.push({
      name: 'cleanAmount cross-currency (EUR→USD)',
      input: '"1,50" (USD currency)',
      expected: '1.50',
      actual: clean4,
      passed: clean4 === '1.50',
    });

    const passed = testResults.filter(r => r.passed).length;
    logger.log(LOG_TAG, `Tests completed: ${passed}/${testResults.length} passed`);
    testResults.forEach(r => {
      logger.log(LOG_TAG, `${r.passed ? '✓' : '✗'} ${r.name}: ${r.actual}`);
    });

    setResults(testResults);
  }, [parse, displayUnit, currency]);

  const passedCount = results.filter(r => r.passed).length;

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar title="Parse Utilities Test" onBackPressed={() => navigation.goBack()} />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <AquaText.subtitleSemiBold text="Parse Utilities Tests" style={{ marginBottom: 8 }} />

        <AquaText.body2Medium
          text={`Display Unit: ${displayUnit} | Currency: ${currency}`}
          color={theme.colors.textSecondary}
          style={{ marginBottom: 16 }}
        />

        <AquaButton.primary text="Run Tests" onPress={runParseTests} style={styles.button} />

        {results.length > 0 && (
          <>
            <View style={styles.summaryRow}>
              <AquaText.subtitleSemiBold text="Results" />
              <AquaText.body2SemiBold
                text={`${passedCount}/${results.length} passed`}
                color={
                  passedCount === results.length
                    ? theme.colors.accentSuccess
                    : theme.colors.accentDanger
                }
              />
            </View>

            {results.map((result, index) => (
              <AquaCard.surface
                key={index}
                borderRadius={8}
                style={{
                  ...styles.resultCard,
                  borderLeftColor: result.passed
                    ? theme.colors.accentSuccess
                    : theme.colors.accentDanger,
                  borderLeftWidth: 4,
                }}
              >
                <AquaText.body2SemiBold
                  text={`${result.passed ? '✓' : '✗'} ${result.name}`}
                  color={result.passed ? theme.colors.textPrimary : theme.colors.accentDanger}
                />
                <AquaText.caption1Medium
                  text={`Input: ${result.input}`}
                  color={theme.colors.textSecondary}
                  style={{ marginTop: 4 }}
                />
                <AquaText.caption1Medium
                  text={`Expected: ${result.expected}`}
                  color={theme.colors.textSecondary}
                />
                <AquaText.caption1Medium
                  text={`Actual: ${result.actual}`}
                  color={result.passed ? theme.colors.accentSuccess : theme.colors.accentDanger}
                />
              </AquaCard.surface>
            ))}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 20,
  },
  button: {
    width: '100%',
    marginBottom: 24,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  resultCard: {
    padding: 12,
    marginBottom: 8,
  },
});
