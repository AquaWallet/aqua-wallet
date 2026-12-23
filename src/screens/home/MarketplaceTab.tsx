import React from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { AquaTopAppBar } from '../../components/AppBar/AquaTopAppBar';
import { AquaCountryFlag } from '../../components/CountryFlag/AquaCountryFlag';
import { AquaIcon } from '../../components/Icon/AquaIcon';
import { MarketplaceTile, MARKETPLACE_TILE_HEIGHT } from '../../components/Tile/MarketplaceTile';
import { MarketplaceListItem } from '../../components/Tile/MarketplaceListItem';
import { AquaGlowGradient } from '../../components/Gradient/AquaGlowGradient';
import {
  marketplaceLogoCircleColor,
  marketplaceLogoIconGradient,
  marketplaceTileGradient,
  NEUTRAL_TILE_COLOR,
} from '../../components/Tile/marketplaceGradients';
import { AquaSkeleton } from '../../components/AquaSkeleton/AquaSkeleton';
import { EmptyListState } from '../../components/EmptyListState/EmptyListState';
import { AquaButton } from '../../components/Button/AquaButton';
import { useNavBarContentInset } from '../../components/BottomNavBar/BottomNavBar';
import { useAppNavigation, Routes, HomeTab } from '../../navigation';
import {
  useApp,
  useWalletSettings,
  useMarketplaceTiles,
  useFeatureFlags,
  FeatureFlagKeys,
  useTranslation,
} from '../../services';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';
import { useMarketplaceTileRegistry, TileConfig } from './marketplaceTileRegistry';
import { resolveMarketplaceTile } from './marketplaceTileResolver';
import { pluginRegistry } from '../../plugins';

const MAX_FEATURED_TILES = 4;
const GRID_COLUMNS = 2;
const LIST_SKELETON_HEIGHT = 225;

export const MarketplaceTab: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { currentWallet } = useApp();
  const { region } = useWalletSettings(currentWallet?.id ?? '');
  const { tiles, isLoading, error, retry } = useMarketplaceTiles(region);
  const { flags } = useFeatureFlags();
  const { t, i18n } = useTranslation();
  const navBarContentInset = useNavBarContentInset();
  const registry = useMarketplaceTileRegistry();
  const handleBtcMap = () => navigation.navigate(Routes.BTC_MAP);

  // `btc_map` only gates the header icon: the registry has no entry for it, so it is no grid tile.
  const isBtcMapActive = tiles.some(tile => tile.key === 'btc_map' && tile.state === 'active');

  const mockTiles = flags[FeatureFlagKeys.mockMarketplaceTiles] ?? false;
  const activeTileConfigs: TileConfig[] = mockTiles
    ? Object.values(registry).filter(config => config !== undefined)
    : tiles
        .map(tile =>
          resolveMarketplaceTile(tile, registry[tile.key], {
            language: i18n.language,
            openUrl: (url, title) => navigation.navigate(Routes.WEBVIEW, { url, title }),
          }),
        )
        .filter(config => config !== null);

  const pluginTileConfigs: TileConfig[] = pluginRegistry
    .getMarketplaceTiles()
    .map(({ tile, isEnabled, routeKey }) => ({
      icon: tile.icon,
      title: tile.title,
      color: tile.color ?? NEUTRAL_TILE_COLOR,
      subtitle: t(tile.subtitleKey),
      isEnabled,
      onTap: () => {
        // routeKey is validated via PluginRouteParams at registration time;
        // cast is safe since all plugin routes have undefined params.
        (navigation.navigate as (route: string) => void)(routeKey);
      },
    }));

  const allTileConfigs = [...activeTileConfigs, ...pluginTileConfigs];
  const featuredTiles = allTileConfigs.slice(0, MAX_FEATURED_TILES);
  const listedTiles = allTileConfigs.slice(MAX_FEATURED_TILES);
  const featuredRows: TileConfig[][] = [];
  for (let i = 0; i < featuredTiles.length; i += GRID_COLUMNS) {
    featuredRows.push(featuredTiles.slice(i, i + GRID_COLUMNS));
  }

  const handleRegionPress = () => {
    navigation.navigate(Routes.REGION_SETTINGS, {
      returnTo: Routes.HOME,
      returnParams: { openTab: HomeTab.MARKETPLACE },
    });
  };

  const renderContent = () => {
    if (isLoading) {
      return (
        <AquaSkeleton.Group gap={spacing.m1}>
          {[0, 1].map(row => (
            <View key={row} style={styles.row}>
              {[0, 1].map(column => (
                <View key={column} style={styles.gridTile}>
                  <AquaSkeleton.Box
                    width="100%"
                    height={MARKETPLACE_TILE_HEIGHT}
                    borderRadius={spacing.s}
                  />
                </View>
              ))}
            </View>
          ))}
          <AquaSkeleton.Box width="100%" height={LIST_SKELETON_HEIGHT} borderRadius={spacing.s} />
        </AquaSkeleton.Group>
      );
    }

    if (error) {
      return (
        <View style={styles.errorContainer}>
          <View style={styles.errorMessage}>
            <EmptyListState
              icon={<AquaIcon.warning color={theme.colors.textInverse} size={24} />}
              iconVariant="warning"
              title={t('somethingWentWrongTitle')}
              subtitle={t('marketplaceLoadErrorMessage')}
              paragraphSubtitle
              paddingTop={spacing.xl1}
              style={styles.errorMessageModule}
            />
          </View>
          <AquaButton.primary text={t('tryAgain')} onPress={retry} />
        </View>
      );
    }

    return (
      <>
        <View style={styles.grid}>
          {featuredRows.map((row, rowIndex) => (
            <View key={rowIndex} style={styles.row}>
              {row.map((tile, columnIndex) => (
                <View key={columnIndex} style={styles.gridTile}>
                  <MarketplaceTile
                    {...tile}
                    tone="onColor"
                    background={<AquaGlowGradient palette={marketplaceTileGradient(tile.color)} />}
                    logoCircleColor={
                      tile.isLogo
                        ? marketplaceLogoCircleColor(tile.color, tile.logoColor)
                        : undefined
                    }
                  />
                </View>
              ))}
              {row.length < GRID_COLUMNS && <View style={styles.gridTile} />}
            </View>
          ))}
        </View>
        {listedTiles.length > 0 && (
          <View style={[styles.listGroup, { backgroundColor: theme.colors.surfacePrimary }]}>
            {listedTiles.map((tile, index) => (
              <MarketplaceListItem
                key={index}
                {...tile}
                background={
                  <AquaGlowGradient
                    palette={
                      tile.isLogo
                        ? marketplaceLogoIconGradient(tile.color, tile.logoColor)
                        : marketplaceTileGradient(tile.color)
                    }
                  />
                }
                showSeparator={index < listedTiles.length - 1}
              />
            ))}
          </View>
        )}
      </>
    );
  };

  return (
    <>
      <AquaTopAppBar
        title={t('marketplaceTitle')}
        showBackButton={false}
        showCloseButton={false}
        leftAction={
          isBtcMapActive ? (
            <TouchableOpacity onPress={handleBtcMap} hitSlop={10}>
              <AquaIcon.map color={theme.colors.textPrimary} size={24} />
            </TouchableOpacity>
          ) : undefined
        }
        actions={
          region
            ? [
                <TouchableOpacity key="region" onPress={handleRegionPress}>
                  <AquaCountryFlag iso={region} size={24} />
                </TouchableOpacity>,
              ]
            : undefined
        }
      />
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={[
          styles.scrollContent,
          error && styles.scrollContentFill,
          { paddingBottom: navBarContentInset },
        ]}
      >
        {renderContent()}
      </ScrollView>
    </>
  );
};

const styles = StyleSheet.create({
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: spacing.m1,
    gap: spacing.m2,
  },
  grid: {
    gap: spacing.m1,
  },
  row: {
    flexDirection: 'row',
    gap: spacing.m1,
  },
  gridTile: {
    flex: 1,
  },
  listGroup: {
    borderRadius: spacing.s,
    overflow: 'hidden',
  },
  scrollContentFill: {
    flexGrow: 1,
  },
  errorContainer: {
    flex: 1,
  },
  errorMessage: {
    flex: 1,
    justifyContent: 'center',
    paddingVertical: spacing.m1,
  },
  errorMessageModule: {
    paddingBottom: spacing.xl1,
  },
});
