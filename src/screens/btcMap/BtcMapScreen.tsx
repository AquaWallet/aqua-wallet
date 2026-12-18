import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  Linking,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
  useWindowDimensions,
  I18nManager,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Camera,
  GeoJSONSource,
  Images,
  Layer,
  Map,
  UserLocation,
  type CameraRef,
  type GeoJSONSourceRef,
  type MapRef,
  type ViewStateChangeEvent,
} from '@maplibre/maplibre-react-native';
import { AquaTopAppBar } from '../../components/AppBar/AquaTopAppBar';
import { AquaButton } from '../../components/Button/AquaButton';
import { AquaListItem } from '../../components/ListItem/AquaListItem';
import { AquaSearchField } from '../../components/SearchField/AquaSearchField';
import { AquaText } from '../../components/Text/AquaText';
import { AquaIcon } from '../../components/Icon/AquaIcon';
import { useAppNavigation } from '../../navigation';
import {
  fetchBtcMapEvents,
  fetchAllBtcMapPlaces,
  fetchBtcMapPlacesAround,
  isBtcMapPlaceBoosted,
  searchBtcMap,
  type BtcMapArea,
  type BtcMapEvent,
  type BtcMapPlace,
  type BtcMapSearchResults,
} from '../../services/marketplace/btcMap';
import { BtcMapPlaceSheet } from './BtcMapPlaceSheet';
import { BTC_MAP_ICONS } from './btcMapIcons';
import { clusterBounds } from './clusterBounds';
import { COUNTRY_BOUNDS } from './countryBounds';
import { fetchCurrentPosition, requestLocationPermission } from './currentPosition';
import { loadPlaceNames, searchPlaceNames, type NamedPlace } from './placeSearch';
import { openUrl, safeUrl } from './openUrl';
import { useApp, useTranslation, useWalletSettings } from '../../services';
import { formatLocalized } from '../../services/utils/date';
import { useAquaTheme } from '../../theme/theme';
import { errorForLog, logger } from '../../utils/logger';

const LOG_TAG = 'BtcMapScreen';
// Pins stop clustering past CLUSTER_MAX_ZOOM, then gain category icons and names
const CLUSTER_MAX_ZOOM = 12;
const ICON_MIN_ZOOM = 13;
const LABEL_MIN_ZOOM = ICON_MIN_ZOOM;
const LABEL_FADE_ZOOMS = 0.5;
// Enough leaves to bound a cluster without shipping thousands of features over the bridge
const CLUSTER_LEAVES_LIMIT = 2000;
const CLUSTER_FIT_PADDING = { top: 80, right: 48, bottom: 80, left: 48 };
const MAP_STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const MIN_QUERY_LENGTH = 2;
const GEONAMES_CREDIT = '© GeoNames · CC BY 4.0';
// AQUA's joke regions: Antarctica, Luna, Mars
const NOT_A_COUNTRY = ['AQ', 'LN', 'XM'];
// Large countries get the merchants nearest their centre first; the full list fills in the rest
const MAX_REGION_RADIUS_KM = 800;
const PLACE_ZOOM = 17;
const EVENT_ZOOM = 14;

type Viewport = Pick<ViewStateChangeEvent, 'center' | 'bounds'>;

function distanceKm([lon1, lat1]: [number, number], [lon2, lat2]: [number, number]): number {
  const toRad = Math.PI / 180;
  const a =
    Math.sin(((lat2 - lat1) * toRad) / 2) ** 2 +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(((lon2 - lon1) * toRad) / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Distances follow the app language's digits and separators, like its dates.
/** The country from the phone's language and region setting, e.g. "TH" for English (Thailand). */
function phoneCountry(): string | undefined {
  const locale =
    I18nManager.getConstants().localeIdentifier ?? Intl.DateTimeFormat().resolvedOptions().locale;
  return locale?.match(/[-_]([A-Z]{2})(?:[-_@]|$)/)?.[1];
}

const mercatorY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));

/**
 * The country's centre, the zoom that fits it on screen, and the radius around the
 * centre that covers it. The zoom is worked out here because Android applies a camera's
 * initial bounds before the map has a size, which fits them at zoom 0.
 */
function regionArea(iso: string | undefined, width: number, height: number) {
  const bounds = iso ? COUNTRY_BOUNDS[iso] : undefined;
  if (!bounds) return null;
  const [west, south, east, north] = bounds;
  const center: [number, number] = [(west + east) / 2, (south + north) / 2];
  // MapLibre tiles are 512 px; leave a margin so the country's edges stay on screen
  const fitWidth = Math.log2(((width * 0.8) / 512) * (360 / Math.max(east - west, 0.01)));
  const fitHeight = Math.log2(
    ((height * 0.6) / 512) *
      ((2 * Math.PI) / Math.max(mercatorY(north) - mercatorY(south), 0.0002)),
  );
  const zoom = Math.max(1, Math.min(fitWidth, fitHeight, 12));
  const radiusKm = Math.min(distanceKm(center, [east, north]), MAX_REGION_RADIUS_KM);
  return { center, zoom, radiusKm };
}

function formatDistanceNumber(value: number, fractionDigits: number, language: string): string {
  try {
    return value.toLocaleString(language, { maximumFractionDigits: fractionDigits });
  } catch {
    return value.toFixed(fractionDigits);
  }
}

function placeFeatures(places: BtcMapPlace[]): GeoJSON.FeatureCollection<GeoJSON.Point> {
  const now = Date.now();
  return {
    type: 'FeatureCollection',
    features: places.map(place => ({
      type: 'Feature',
      id: place.id,
      geometry: { type: 'Point', coordinates: [place.lon, place.lat] },
      properties: {
        id: place.id,
        boosted: isBtcMapPlaceBoosted(place, now),
        name: place.name ?? '',
        icon: place.icon && Object.hasOwn(BTC_MAP_ICONS, place.icon) ? place.icon : '',
      },
    })),
  };
}

function eventFeatures(events: BtcMapEvent[]): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: 'FeatureCollection',
    features: events.map(event => ({
      type: 'Feature',
      id: event.id,
      geometry: { type: 'Point', coordinates: [event.lon, event.lat] },
      properties: { id: event.id },
    })),
  };
}

function formatEventDate({ starts_at, ends_at }: BtcMapEvent): string {
  const options: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' };
  const start = formatLocalized(new Date(starts_at), options);
  return ends_at ? `${start} – ${formatLocalized(new Date(ends_at), options)}` : start;
}

export const BtcMapScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const { t, i18n } = useTranslation();
  const navigation = useAppNavigation();
  const mapRef = useRef<MapRef>(null);
  const cameraRef = useRef<CameraRef>(null);
  // Read once: the wallet's region, or the phone's country when that isn't a real place
  const { width, height } = useWindowDimensions();
  const { currentWallet } = useApp();
  const { region: walletRegion } = useWalletSettings(currentWallet?.id ?? '');
  const [region] = useState(() =>
    regionArea(
      walletRegion && !NOT_A_COUNTRY.includes(walletRegion) ? walletRegion : phoneCountry(),
      width,
      height,
    ),
  );
  const sourceRef = useRef<GeoJSONSourceRef>(null);
  const viewportRef = useRef<Viewport | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [userPosition, setUserPosition] = useState<[number, number] | null>(null);
  const [hasLocation, setHasLocation] = useState(false);
  const [places, setPlaces] = useState<BtcMapPlace[]>([]);
  const [selectedPlace, setSelectedPlace] = useState<BtcMapPlace | null>(null);
  const [events, setEvents] = useState<BtcMapEvent[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<BtcMapEvent | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const searchRequestRef = useRef<AbortController | null>(null);
  const locationRequestRef = useRef<AbortController | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFieldKey, setSearchFieldKey] = useState(0);
  const [searchResults, setSearchResults] = useState<BtcMapSearchResults | null>(null);
  // Countries and cities from the bundled GeoNames data: BTC Map's search only knows merchants and
  // its community areas, so "Bangkok" would otherwise only match shops named after it.
  const [namedPlaces, setNamedPlaces] = useState<NamedPlace[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  const isSearchOpen = searchQuery.trim().length >= MIN_QUERY_LENGTH;

  const formatDistance = (km: number): string => {
    if (km < 1) {
      return t('btcMapDistanceMeters', {
        distance: formatDistanceNumber(km * 1000, 0, i18n.language),
      });
    }
    return t('btcMapDistanceKilometers', {
      distance: formatDistanceNumber(km, km < 10 ? 1 : 0, i18n.language),
    });
  };

  useEffect(() => {
    const eventsRequest = new AbortController();
    fetchBtcMapEvents(eventsRequest.signal)
      .then(setEvents)
      .catch(error => {
        if (!eventsRequest.signal.aborted)
          logger.warn(LOG_TAG, 'Could not load events', errorForLog(error));
      });
    return () => {
      eventsRequest.abort();
      searchRequestRef.current?.abort();
      locationRequestRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (mapReady && userPosition) {
      cameraRef.current?.easeTo({ center: userPosition, zoom: 12, duration: 500 });
    }
  }, [mapReady, userPosition]);

  // Parse the bundled place names once the map has drawn, so the first search is instant
  useEffect(() => {
    if (mapReady) loadPlaceNames();
  }, [mapReady]);

  // Every merchant at once, so the map clusters them at any zoom instead of asking to zoom in
  // The region loads first so its merchants show while the full list downloads
  useEffect(() => {
    let active = true;
    let haveAll = false;
    let haveRegion = false;
    if (region) {
      const [lon, lat] = region.center;
      fetchBtcMapPlacesAround(lat, lon, region.radiusKm)
        .then(nearby => {
          if (!active || haveAll) return;
          haveRegion = true;
          setPlaces(nearby);
          setIsLoading(false);
          setLoadFailed(false);
        })
        .catch(error => logger.warn(LOG_TAG, 'Could not load region places', errorForLog(error)));
    }
    fetchAllBtcMapPlaces()
      .then(all => {
        haveAll = true;
        if (active) setPlaces(all);
      })
      .catch(error => {
        logger.warn(LOG_TAG, 'Could not load places', errorForLog(error));
        if (active && !haveRegion) setLoadFailed(true);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadAttempt, region]);

  const onRegionDidChange = ({ nativeEvent }: { nativeEvent: ViewStateChangeEvent }) => {
    viewportRef.current = nativeEvent;
  };

  const onPlacePress = async (event: {
    nativeEvent: { features: GeoJSON.Feature[]; lngLat: [number, number] };
    stopPropagation: () => void;
  }) => {
    event.stopPropagation();
    // React nulls the pooled event once this handler yields, so read it before awaiting
    const { features, lngLat } = event.nativeEvent;
    const feature = features[0];
    const clusterId = feature?.properties?.cluster_id;
    if (typeof clusterId === 'number') {
      try {
        const source = sourceRef.current;
        if (!source) return;
        // Jump straight to everything in the cluster, not just its next split
        const leaves = await source.getClusterLeaves(clusterId, CLUSTER_LEAVES_LIMIT, 0);
        const bounds = clusterBounds(leaves);
        if (bounds) {
          cameraRef.current?.fitBounds(bounds, { padding: CLUSTER_FIT_PADDING, duration: 500 });
        } else {
          const zoom = await source.getClusterExpansionZoom(clusterId);
          cameraRef.current?.easeTo({ center: lngLat, zoom, duration: 300 });
        }
      } catch (error) {
        logger.warn(LOG_TAG, 'Could not expand cluster', errorForLog(error));
      }
      return;
    }
    const id = feature?.properties?.id;
    setSelectedEvent(null);
    setSelectedPlace(places.find(place => place.id === id) ?? null);
  };

  const onEventPress = (event: {
    nativeEvent: { features: GeoJSON.Feature[] };
    stopPropagation: () => void;
  }) => {
    event.stopPropagation();
    const id = event.nativeEvent.features[0]?.properties?.id;
    setSelectedPlace(null);
    setSelectedEvent(events.find(e => e.id === id) ?? null);
  };

  const runSearch = async (query: string) => {
    searchRequestRef.current?.abort();
    const trimmed = query.trim();
    setSearchQuery(trimmed);
    if (trimmed.length < MIN_QUERY_LENGTH) {
      setNamedPlaces([]);
      setSearchResults(null);
      setIsSearching(false);
      setSearchFailed(false);
      return;
    }

    setIsSearching(true);
    setSearchFailed(false);
    const request = new AbortController();
    searchRequestRef.current = request;
    setNamedPlaces(searchPlaceNames(trimmed, i18n.language));
    try {
      const results = await searchBtcMap(trimmed, request.signal);
      if (request.signal.aborted) return;
      setSearchResults(results);
    } catch (error) {
      if (!request.signal.aborted) {
        logger.warn(LOG_TAG, 'Search failed', errorForLog(error));
        setSearchResults(null);
        setSearchFailed(true);
      }
    } finally {
      if (!request.signal.aborted) setIsSearching(false);
    }
  };

  const closeSearch = () => {
    Keyboard.dismiss();
    searchRequestRef.current?.abort();
    setSearchQuery('');
    setSearchResults(null);
    setNamedPlaces([]);
    setIsSearching(false);
    setSearchFailed(false);
    setSearchFieldKey(key => key + 1);
  };

  const selectSearchedPlace = (place: BtcMapPlace) => {
    closeSearch();
    setPlaces(current =>
      current.some(existing => existing.id === place.id) ? current : [...current, place],
    );
    setSelectedEvent(null);
    setSelectedPlace(place);
    cameraRef.current?.easeTo({ center: [place.lon, place.lat], zoom: PLACE_ZOOM, duration: 500 });
  };

  const selectSearchedEvent = (event: BtcMapEvent) => {
    closeSearch();
    setSelectedPlace(null);
    setSelectedEvent(event);
    cameraRef.current?.easeTo({ center: [event.lon, event.lat], zoom: EVENT_ZOOM, duration: 500 });
  };

  const fitSearchedBounds = (bbox: BtcMapArea['bbox']) => {
    closeSearch();
    setSelectedPlace(null);
    cameraRef.current?.fitBounds(bbox, {
      padding: { top: 40, right: 40, bottom: 40, left: 40 },
      duration: 500,
    });
  };

  // Sort merchants by distance from where the user is looking, falling back to their location
  const searchOrigin = viewportRef.current?.center ?? userPosition;
  const sortedSearchPlaces = (searchResults?.places ?? [])
    .map(place => ({
      place,
      km: searchOrigin ? distanceKm(searchOrigin, [place.lon, place.lat]) : undefined,
    }))
    .sort((a, b) => (a.km ?? 0) - (b.km ?? 0));
  const hasSearchResults =
    namedPlaces.length > 0 ||
    (!!searchResults &&
      (searchResults.areas.length > 0 ||
        searchResults.places.length > 0 ||
        searchResults.events.length > 0));

  const renderSearchResults = () => {
    if (isSearching && !searchResults && namedPlaces.length === 0) {
      return (
        <View style={styles.searchMessage}>
          <ActivityIndicator color={theme.colors.accentBrand} />
        </View>
      );
    }
    if (!hasSearchResults) {
      return (
        <View style={styles.searchMessage}>
          <AquaText.body2
            text={searchFailed ? t('btcMapSearchFailed') : t('btcMapSearchNoResults')}
            color={theme.colors.textSecondary}
          />
        </View>
      );
    }
    return (
      <ScrollView keyboardShouldPersistTaps="handled">
        {namedPlaces.map(place => (
          <AquaListItem
            key={place.key}
            title={place.name}
            subtitle={place.detail}
            iconLeading={<AquaIcon.map size={20} color={theme.colors.textSecondary} />}
            onTap={() => fitSearchedBounds(place.bbox)}
            titleMaxLines={1}
            subtitleMaxLines={1}
            showSeparator
          />
        ))}
        {namedPlaces.length > 0 && (
          // GeoNames is CC BY 4.0: credit it wherever its city and country names are shown
          <AquaText.caption1
            text={GEONAMES_CREDIT}
            color={theme.colors.textTertiary}
            style={styles.searchCredit}
          />
        )}
        {searchResults?.areas.map(area => (
          <AquaListItem
            key={`area-${area.id}`}
            title={area.name}
            subtitle={t('btcMapSearchArea')}
            iconLeading={<AquaIcon.map size={20} color={theme.colors.textSecondary} />}
            onTap={() => fitSearchedBounds(area.bbox)}
            titleMaxLines={1}
            showSeparator
          />
        ))}
        {searchResults?.events.map(event => (
          <AquaListItem
            key={`event-${event.id}`}
            title={event.name}
            subtitle={formatEventDate(event)}
            iconLeading={<AquaIcon.pending size={20} color={theme.colors.textSecondary} />}
            onTap={() => selectSearchedEvent(event)}
            titleMaxLines={1}
            showSeparator
          />
        ))}
        {sortedSearchPlaces.map(({ place, km }) => (
          <AquaListItem
            key={`place-${place.id}`}
            title={place.name || t('btcMapUnnamedPlace')}
            subtitle={place.address}
            titleTrailing={km !== undefined ? formatDistance(km) : undefined}
            onTap={() => selectSearchedPlace(place)}
            titleMaxLines={1}
            subtitleMaxLines={1}
            showSeparator
          />
        ))}
      </ScrollView>
    );
  };

  const retry = () => {
    setIsLoading(true);
    setLoadFailed(false);
    setLoadAttempt(attempt => attempt + 1);
  };

  const centerOnUser = async () => {
    if (userPosition) {
      cameraRef.current?.easeTo({ center: userPosition, zoom: 12, duration: 500 });
      return;
    }
    try {
      if (!(await requestLocationPermission())) {
        Alert.alert(t('btcMapLocationPermissionTitle'), t('btcMapLocationPermissionMessage'), [
          { text: t('cancel') },
          { text: t('openSettings'), onPress: () => Linking.openSettings() },
        ]);
        return;
      }
      locationRequestRef.current?.abort();
      const request = new AbortController();
      locationRequestRef.current = request;
      const position = await fetchCurrentPosition(request.signal);
      if (request.signal.aborted) return;
      if (!position) {
        logger.warn(LOG_TAG, 'No location fix');
        return;
      }
      setHasLocation(true);
      setUserPosition([position.coords.longitude, position.coords.latitude]);
    } catch (error) {
      // The user can still explore the map manually.
      logger.warn(LOG_TAG, 'Could not center on the location', errorForLog(error));
    }
  };

  const features = useMemo(() => placeFeatures(places), [places]);
  const eventCollection = useMemo(() => eventFeatures(events), [events]);

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['bottom']}
    >
      <AquaTopAppBar
        title={t('marketplaceScreenBtcMapButton')}
        showCloseButton={false}
        onBackPressed={() => navigation.goBack()}
      />
      <View style={styles.mapContainer}>
        <Map
          ref={mapRef}
          mapStyle={MAP_STYLE}
          style={styles.map}
          attribution
          attributionPosition={{ top: 80, left: 16 }}
          // Below the My location button
          compassPosition={{ top: 126, right: 16 }}
          onDidFinishLoadingMap={() => setMapReady(true)}
          onRegionDidChange={onRegionDidChange}
          onPress={() => {
            Keyboard.dismiss();
            setSelectedPlace(null);
            setSelectedEvent(null);
          }}
        >
          <Images images={BTC_MAP_ICONS} />
          <Camera
            ref={cameraRef}
            initialViewState={
              region ? { center: region.center, zoom: region.zoom } : { center: [0, 20], zoom: 2 }
            }
          />
          <GeoJSONSource
            ref={sourceRef}
            id="btc-map-places"
            data={features}
            cluster
            clusterRadius={50}
            clusterMaxZoom={CLUSTER_MAX_ZOOM}
            onPress={onPlacePress}
          >
            <Layer
              id="btc-map-clusters"
              source="btc-map-places"
              type="circle"
              filter={['has', 'point_count']}
              paint={{ 'circle-color': theme.colors.accentBrand, 'circle-radius': 22 }}
            />
            <Layer
              id="btc-map-cluster-count"
              source="btc-map-places"
              type="symbol"
              filter={['has', 'point_count']}
              layout={{
                'text-field': ['get', 'point_count_abbreviated'],
                // Must be a font the map style's glyph server has, or MapLibre drops the clusters
                'text-font': ['Noto Sans Bold'],
                'text-size': 13,
              }}
              paint={{ 'text-color': theme.colors.textInverse }}
            />
            <Layer
              id="btc-map-merchants"
              source="btc-map-places"
              type="circle"
              filter={['!', ['has', 'point_count']]}
              paint={{
                'circle-color': [
                  'case',
                  ['get', 'boosted'],
                  theme.colors.accentWarning,
                  theme.colors.accentBrand,
                ],
                'circle-radius': [
                  'interpolate',
                  ['linear'],
                  ['zoom'],
                  ICON_MIN_ZOOM - 1,
                  ['case', ['get', 'boosted'], 11, 8],
                  ICON_MIN_ZOOM,
                  ['case', ['get', 'boosted'], 15, 13],
                ],
                'circle-stroke-color': theme.colors.surfacePrimary,
                'circle-stroke-width': 2,
              }}
            />
            <Layer
              id="btc-map-merchant-icons"
              source="btc-map-places"
              type="symbol"
              minzoom={ICON_MIN_ZOOM - 1}
              filter={['all', ['!', ['has', 'point_count']], ['!=', ['get', 'icon'], '']]}
              layout={{
                'icon-image': ['get', 'icon'],
                'icon-size': [
                  'interpolate',
                  ['linear'],
                  ['zoom'],
                  ICON_MIN_ZOOM - 1,
                  0.2,
                  ICON_MIN_ZOOM,
                  0.9,
                ],
                'icon-allow-overlap': true,
                'icon-ignore-placement': true,
              }}
              paint={{
                'icon-color': theme.colors.textInverse,
                'icon-opacity': [
                  'interpolate',
                  ['linear'],
                  ['zoom'],
                  ICON_MIN_ZOOM - 1,
                  0,
                  ICON_MIN_ZOOM,
                  1,
                ],
              }}
            />
            <Layer
              id="btc-map-merchant-names"
              source="btc-map-places"
              type="symbol"
              minzoom={LABEL_MIN_ZOOM}
              filter={['all', ['!', ['has', 'point_count']], ['!=', ['get', 'name'], '']]}
              layout={{
                'text-field': ['get', 'name'],
                'text-font': ['Noto Sans Regular'],
                'text-size': 12,
                'text-anchor': 'top',
                'text-offset': [0, 1.4],
                'text-max-width': 8,
              }}
              paint={{
                'text-color': theme.colors.textPrimary,
                'text-halo-color': theme.colors.surfaceBackground,
                'text-halo-width': 1.5,
                'text-opacity': [
                  'interpolate',
                  ['linear'],
                  ['zoom'],
                  LABEL_MIN_ZOOM,
                  0,
                  LABEL_MIN_ZOOM + LABEL_FADE_ZOOMS,
                  1,
                ],
              }}
            />
          </GeoJSONSource>
          <GeoJSONSource id="btc-map-events" data={eventCollection} onPress={onEventPress}>
            <Layer
              id="btc-map-event-pins"
              source="btc-map-events"
              type="circle"
              paint={{
                'circle-color': theme.colors.accentSuccess,
                'circle-radius': 9,
                'circle-stroke-color': theme.colors.surfacePrimary,
                'circle-stroke-width': 2,
              }}
            />
          </GeoJSONSource>
          {hasLocation && (
            // Neutral, not MapLibre's default blue, so it can't be mistaken for a merchant pin.
            // Rendered last so it sits above the pins.
            <UserLocation>
              <Layer
                id="btc-map-user-halo"
                source="mlrn-user-location"
                type="circle"
                paint={{
                  'circle-color': theme.colors.textPrimary,
                  'circle-opacity': 0.15,
                  'circle-radius': 20,
                }}
              />
              <Layer
                id="btc-map-user-dot"
                source="mlrn-user-location"
                type="circle"
                paint={{
                  'circle-color': theme.colors.textPrimary,
                  'circle-radius': 7,
                  'circle-stroke-color': theme.colors.surfacePrimary,
                  'circle-stroke-width': 3,
                }}
              />
            </UserLocation>
          )}
        </Map>

        <View style={styles.locationButton}>
          <AquaButton.utility text={t('btcMapMyLocation')} onPress={centerOnUser} />
        </View>

        <View style={styles.search} pointerEvents="box-none">
          <View style={styles.searchRow} pointerEvents="box-none">
            <AquaSearchField
              key={searchFieldKey}
              hint={t('btcMapSearchHint')}
              onChanged={runSearch}
              onSubmitted={runSearch}
              debounceTime={350}
              style={styles.searchField}
            />
            {isSearchOpen && (
              <TouchableOpacity
                onPress={closeSearch}
                hitSlop={10}
                style={[styles.searchClose, { backgroundColor: theme.colors.surfacePrimary }]}
                accessibilityRole="button"
                accessibilityLabel={t('close')}
              >
                <AquaIcon.close size={20} color={theme.colors.textPrimary} />
              </TouchableOpacity>
            )}
          </View>
          {isSearchOpen && (
            <View style={[styles.searchResults, { backgroundColor: theme.colors.surfacePrimary }]}>
              {renderSearchResults()}
            </View>
          )}
        </View>

        {!isSearchOpen && !selectedPlace && !selectedEvent && (isLoading || loadFailed) && (
          <View style={[styles.status, { backgroundColor: theme.colors.surfacePrimary }]}>
            {isLoading ? (
              <ActivityIndicator color={theme.colors.accentBrand} />
            ) : (
              <AquaText.body2 text={t('btcMapLoadFailed')} color={theme.colors.textSecondary} />
            )}
            {loadFailed && (
              <AquaButton.tertiary text={t('tryAgain')} onPress={retry} size="small" />
            )}
          </View>
        )}

        {!isSearchOpen && selectedPlace && (
          <BtcMapPlaceSheet
            key={selectedPlace.id}
            place={selectedPlace}
            onClose={() => setSelectedPlace(null)}
          />
        )}

        {!isSearchOpen && selectedEvent && (
          <View style={[styles.eventCard, { backgroundColor: theme.colors.surfacePrimary }]}>
            <AquaText.subtitleSemiBold text={selectedEvent.name} maxLines={2} />
            <AquaText.body2
              text={formatEventDate(selectedEvent)}
              color={theme.colors.textSecondary}
            />
            {!!safeUrl(selectedEvent.website) && (
              <AquaButton.secondary
                text={t('btcMapEventWebsite')}
                onPress={() => openUrl(selectedEvent.website!)}
                size="small"
              />
            )}
          </View>
        )}
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  mapContainer: { flex: 1 },
  map: { flex: 1 },
  locationButton: { position: 'absolute', top: 80, right: 16 },
  search: { position: 'absolute', top: 16, left: 16, right: 16, bottom: 20 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchField: { flex: 1, width: undefined },
  searchClose: {
    width: 48,
    height: 48,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchResults: { marginTop: 8, borderRadius: 8, overflow: 'hidden', flexShrink: 1 },
  searchMessage: { padding: 16, alignItems: 'center' },
  searchCredit: { paddingHorizontal: 16, paddingVertical: 6 },
  status: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 20,
    borderRadius: 8,
    padding: 16,
    alignItems: 'center',
    gap: 8,
  },
  eventCard: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 20,
    borderRadius: 8,
    padding: 16,
    gap: 12,
  },
});
