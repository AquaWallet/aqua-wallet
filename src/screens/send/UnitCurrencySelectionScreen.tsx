import React, { useState, useMemo } from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAquaTheme } from '../../theme/theme';
import { surfaceShadow } from '../../theme/shadow';
import {
  AquaText,
  AquaListItem,
  AquaRadio,
  AquaSearchField,
  AquaTopAppBar,
  AquaCountryFlag,
  AquaSkeleton,
  AquaIcon,
  EmptyListState,
} from '../../components';
import { useAppNavigation, Routes } from '../../navigation';
import { useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { RootStackParamList } from '../../navigation/types';
import {
  useAvailableCurrencies,
  useUtils,
  useTranslation,
  DisplayUnit,
  DISPLAY_UNITS,
  CurrencyCode,
} from '../../services';
import type { CurrencyDisplayInfo } from '../../services';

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

export const UnitCurrencySelectionScreen: React.FC = () => {
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.UNIT_CURRENCY_SELECTION>>();
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();

  const { units } = useUtils();

  const { asset, currentUnit, currentCurrency, onSelect } = route.params;
  const initialUnit = currentUnit ?? DisplayUnit.BTC;
  const initialCurrency = currentCurrency ?? CurrencyCode.USD;
  const allowUnitSelection = asset.isBtcLike();

  const [selectedUnit, setSelectedUnit] = useState<DisplayUnit>(initialUnit);
  const [selectedCurrency, setSelectedCurrency] = useState<CurrencyCode>(initialCurrency);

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
    return currencies.filter((currency: CurrencyDisplayInfo) => {
      return currency.name.toLowerCase().startsWith(query);
    });
  }, [searchQuery, currencies]);

  const handleUnitSelect = (unit: DisplayUnit) => {
    setSelectedUnit(unit);
    setTimeout(() => {
      onSelect?.(unit, selectedCurrency);
      navigation.goBack();
    }, 150);
  };

  const handleCurrencySelect = (currency: CurrencyDisplayInfo) => {
    setSelectedCurrency(currency.code);
    setTimeout(() => {
      onSelect?.(selectedUnit, currency.code);
      navigation.goBack();
    }, 150);
  };

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar
        title={allowUnitSelection ? t('unitAndCurrencySettingsTitle') : t('referenceRate')}
        onBackPressed={() => navigation.goBack()}
      />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {allowUnitSelection && (
          <View style={styles.section}>
            <AquaText.body1SemiBold text={t('displayUnits')} style={styles.sectionTitle} />

            <View style={[styles.listContainer, { backgroundColor: theme.colors.surfacePrimary }]}>
              {DISPLAY_UNITS.map((unit, index) => (
                <AquaListItem
                  key={unit}
                  title={units.getAssetUnitLabel(asset, unit)}
                  iconTrailing={<AquaRadio isSelected={unit === selectedUnit} size="small" />}
                  onTap={() => handleUnitSelect(unit)}
                  showSeparator={index < DISPLAY_UNITS.length - 1}
                />
              ))}
            </View>
          </View>
        )}

        <View style={styles.section}>
          {allowUnitSelection && (
            <AquaText.body1SemiBold text={t('referenceCurrency')} style={styles.sectionTitle} />
          )}

          <View style={styles.searchContainer}>
            <AquaSearchField hint={t('searchTitle')} onChanged={setSearchQuery} />
          </View>

          <View style={[styles.listContainer, { backgroundColor: theme.colors.surfacePrimary }]}>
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
                const signAndCode =
                  currency.symbol !== currency.code
                    ? `(${currency.symbol} ${currency.code})`
                    : `(${currency.symbol})`;

                return (
                  <AquaListItem
                    key={currency.code}
                    title={`${currency.name} ${signAndCode}`}
                    iconLeading={<AquaCountryFlag iso={currency.countryCode} />}
                    iconTrailing={
                      <AquaRadio isSelected={currency.code === selectedCurrency} size="small" />
                    }
                    onTap={() => handleCurrencySelect(currency)}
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
    ...surfaceShadow,
  },
  searchContainer: {
    marginBottom: 16,
  },
  searchEmptyState: {
    paddingBottom: 32,
  },
});
