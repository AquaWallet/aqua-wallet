import React, { useState, useMemo } from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAquaTheme } from '../../theme/theme';
import {
  AQUA_TOP_APP_BAR_CONTENT_TOP,
  AquaText,
  AquaListItem,
  AquaRadio,
  AquaSearchField,
  AquaTopAppBar,
  AquaCountryFlag,
  AquaIcon,
  AquaSkeleton,
  EmptyListState,
} from '../../components';
import { useAppNavigation, Routes } from '../../navigation';
import {
  useApp,
  useWalletSettings,
  useAvailableCurrencies,
  formatSourceName,
  ExchangeRateSource,
  DISPLAY_UNITS,
  DEFAULT_WALLET_SETTINGS,
  WalletSettingKeys,
  DisplayUnit,
  useTranslation,
} from '../../services';
import type { CurrencyDisplayInfo } from '../../services';

const getDefaultSource = (currency: CurrencyDisplayInfo): string =>
  currency.sources[0]?.toString() || ExchangeRateSource.COINGECKO;

const CurrencyListSkeleton: React.FC = () => (
  <AquaSkeleton.Group>
    {Array.from({ length: 6 }).map((_, i) => (
      <View
        key={i}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: 16,
          paddingVertical: 14,
        }}
      >
        <AquaSkeleton.Circle size={20} />
        <View style={{ width: 12 }} />
        <AquaSkeleton.Text width={160} />
        <View style={{ flex: 1 }} />
        <AquaSkeleton.Circle size={16} />
      </View>
    ))}
  </AquaSkeleton.Group>
);

export const UnitAndCurrencySettingsScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { currentWallet } = useApp();

  const walletId = currentWallet!.id;
  const { displayUnit, referenceCurrency, priceSource, setValue, setReferenceCurrency } =
    useWalletSettings(walletId);

  const { currencies, isLoading, loadFailed, retry } = useAvailableCurrencies();

  const [searchQuery, setSearchQuery] = useState('');

  const filteredCurrencies = useMemo(() => {
    if (!currencies || currencies.length === 0) {
      return [];
    }

    if (!searchQuery.trim()) {
      return currencies;
    }
    const query = searchQuery.toLowerCase();
    const starts: CurrencyDisplayInfo[] = [];
    const includes: CurrencyDisplayInfo[] = [];

    // Match by name, code or symbol. First by prefix otherwise by inclusion.
    for (const currency of currencies) {
      const name = currency.name.toLowerCase();
      const code = currency.code.toLowerCase();
      const symbol = currency.symbol.toLowerCase();

      if (name.startsWith(query) || code.startsWith(query) || symbol.startsWith(query)) {
        starts.push(currency);
      } else if (name.includes(query) || code.includes(query) || symbol.includes(query)) {
        includes.push(currency);
      }
    }

    return [...starts, ...includes];
  }, [searchQuery, currencies]);

  const handleDisplayUnitChange = async (unit: DisplayUnit) => {
    await setValue(WalletSettingKeys.displayUnit, unit);
  };

  const handleCurrencyPress = async (currency: CurrencyDisplayInfo) => {
    if (currency.sources.length > 1) {
      navigation.navigate(Routes.PRICE_SOURCE, {
        currencyCode: currency.code,
        sources: currency.sources,
      });
    } else {
      await setReferenceCurrency(currency.code, getDefaultSource(currency));
    }
  };

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right']}
    >
      <AquaTopAppBar
        title={t('unitAndCurrencySettingsTitle')}
        onBackPressed={() => navigation.goBack()}
      />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: 16 + insets.bottom }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.section}>
          <AquaText.body1SemiBold text={t('displayUnits')} style={styles.sectionTitle} />

          <View
            style={[
              styles.listContainer,
              {
                backgroundColor: theme.colors.surfacePrimary,
                ...theme.boxShadow,
              },
            ]}
          >
            {DISPLAY_UNITS.map((unit, index) => (
              <AquaListItem
                key={unit}
                title={unit}
                iconTrailing={<AquaRadio isSelected={unit === displayUnit} size="small" />}
                onTap={() => handleDisplayUnitChange(unit)}
                showSeparator={index < DISPLAY_UNITS.length - 1}
              />
            ))}
          </View>
        </View>

        <View style={styles.section}>
          <AquaText.body1SemiBold text={t('referenceCurrency')} style={styles.sectionTitle} />

          <View style={styles.searchContainer}>
            <AquaSearchField hint={t('searchTitle')} onChanged={setSearchQuery} />
          </View>

          <View
            style={[
              styles.listContainer,
              {
                backgroundColor: theme.colors.surfacePrimary,
                ...theme.boxShadow,
              },
            ]}
          >
            {isLoading ? (
              <CurrencyListSkeleton />
            ) : loadFailed ? (
              <EmptyListState
                icon={<AquaIcon.warning size={24} color={theme.colors.textInverse} />}
                iconVariant="warning"
                title={t('currencyListLoadErrorTitle')}
                subtitle={t('currencyListLoadErrorSubtitle')}
                action={{ text: t('tryAgain'), onPress: retry }}
              />
            ) : filteredCurrencies.length === 0 ? (
              <EmptyListState
                icon={<AquaIcon.search size={24} color={theme.colors.textTertiary} />}
                title={t('currencySearchEmptyTitle')}
                subtitle={t('currencySearchEmptySubtitle')}
                style={styles.searchEmptyState}
              />
            ) : (
              filteredCurrencies.map((currency: CurrencyDisplayInfo, index: number) => {
                const isMultiple = currency.sources.length > 1;
                const isReferenceCurrency = currency.code === referenceCurrency;
                const defaultSource = getDefaultSource(currency);

                let displaySource: string;
                if (isReferenceCurrency) {
                  displaySource = formatSourceName(priceSource || defaultSource);
                } else if (isMultiple) {
                  displaySource = t('choosePriceSource');
                } else {
                  displaySource = formatSourceName(defaultSource);
                }

                const signAndCode =
                  currency.symbol !== currency.code
                    ? `(${currency.symbol} ${currency.code})`
                    : `(${currency.symbol})`;

                return (
                  <AquaListItem
                    key={currency.code}
                    title={`${currency.name} ${signAndCode}`}
                    subtitle={displaySource}
                    iconLeading={<AquaCountryFlag iso={currency.countryCode} />}
                    iconTrailing={
                      isMultiple ? (
                        <AquaIcon.chevronForward size={18} color={theme.colors.textSecondary} />
                      ) : (
                        <AquaRadio
                          isSelected={
                            currency.code ===
                            (referenceCurrency || DEFAULT_WALLET_SETTINGS.referenceCurrency)
                          }
                          size="small"
                        />
                      )
                    }
                    onTap={() => handleCurrencyPress(currency)}
                    showSeparator={index < filteredCurrencies.length - 1}
                  />
                );
              })
            )}
          </View>
        </View>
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
    padding: 16,
    paddingTop: AQUA_TOP_APP_BAR_CONTENT_TOP,
  },
  section: {
    marginBottom: 24,
  },
  sectionTitle: {
    marginBottom: 16,
  },
  listContainer: {
    borderRadius: 8,
    overflow: 'hidden',
  },
  searchContainer: {
    marginBottom: 16,
  },
  searchEmptyState: {
    paddingBottom: 32,
  },
});
