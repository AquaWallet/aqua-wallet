import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  ScrollView,
  Share,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { AquaButton } from '../../components/Button/AquaButton';
import { AquaChip } from '../../components/Chip/Chip';
import { AquaIcon } from '../../components/Icon/AquaIcon';
import { AquaListItem } from '../../components/ListItem/AquaListItem';
import { AquaText } from '../../components/Text/AquaText';
import { errorForLog, logger } from '../../utils/logger';
import { openUrl, safeUrl } from './openUrl';
import { Routes, useAppNavigation } from '../../navigation';
import {
  fetchBtcMapBoostQuote,
  fetchBtcMapPlace,
  fetchBtcMapPlaceComments,
  fetchBtcMapPlaceImages,
  isBtcMapPlaceBoosted,
  orderBtcMapBoost,
  type BtcMapBoostDays,
  type BtcMapBoostQuote,
  type BtcMapComment,
  type BtcMapPlace,
  type BtcMapPlaceImage,
} from '../../services/marketplace/btcMap';
import { useAddressValidator, useErrorMessage, useTranslation, useUtils } from '../../services';
import { Asset, AssetId } from '../../services/wallet/types';
import { formatLocalized } from '../../services/utils/date';
import { useAquaTheme } from '../../theme/theme';

const LOG_TAG = 'BtcMapPlaceSheet';

const LIGHTNING_ASSET = Asset.fromId(AssetId.LIGHTNING);
const PHOTO_HEIGHT = 140;
// BTC Map flags places nobody has re-verified for a year as possibly outdated
const OUTDATED_AFTER_MS = 365 * 24 * 60 * 60 * 1000;
const BOOST_OPTIONS: { days: BtcMapBoostDays; quoteKey: keyof BtcMapBoostQuote }[] = [
  { days: 30, quoteKey: 'quote_30d_sat' },
  { days: 90, quoteKey: 'quote_90d_sat' },
  { days: 365, quoteKey: 'quote_365d_sat' },
];

type Mode = 'details' | 'boost';

interface Props {
  place: BtcMapPlace;
  onClose: () => void;
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : formatLocalized(date, { dateStyle: 'medium' }, 'toLocaleDateString');
}

function directionsUrl({ lat, lon, name }: BtcMapPlace): string {
  const label = encodeURIComponent(name ?? '');
  return Platform.OS === 'ios'
    ? `https://maps.apple.com/?daddr=${lat},${lon}&q=${label}`
    : `geo:${lat},${lon}?q=${lat},${lon}(${label})`;
}

export const BtcMapPlaceSheet: React.FC<Props> = ({ place: initialPlace, onClose }) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const navigation = useAppNavigation();
  const { format } = useUtils();
  const { formatError } = useErrorMessage();
  const { validateLightningInvoice } = useAddressValidator();
  const [place, setPlace] = useState(initialPlace);
  const [comments, setComments] = useState<BtcMapComment[] | null>(null);
  const [images, setImages] = useState<BtcMapPlaceImage[]>([]);
  const [mode, setMode] = useState<Mode>('details');
  const [boostQuote, setBoostQuote] = useState<BtcMapBoostQuote | null>(null);
  const [boostDays, setBoostDays] = useState<BtcMapBoostDays>(30);
  const [isOrdering, setIsOrdering] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);

  const orderRequest = useRef<AbortController | null>(null);
  const quoteRequest = useRef<AbortController | null>(null);

  const placeId = initialPlace.id;

  // The parent keys this sheet by place id, so state only needs loading once per mount
  useEffect(() => {
    const request = new AbortController();
    const logFailure = (what: string, error: unknown) => {
      if (!request.signal.aborted)
        logger.warn(LOG_TAG, `Could not load ${what}`, errorForLog(error));
    };
    fetchBtcMapPlace(placeId, request.signal)
      .then(setPlace)
      .catch(error => logFailure('place details', error));
    fetchBtcMapPlaceComments(placeId, request.signal)
      .then(setComments)
      .catch(error => {
        logFailure('comments', error);
        if (!request.signal.aborted) setComments([]);
      });
    fetchBtcMapPlaceImages(placeId, PHOTO_HEIGHT * 3, request.signal)
      .then(setImages)
      .catch(error => logFailure('images', error));
    return () => request.abort();
  }, [placeId]);

  // An order still in flight when the sheet closes must not navigate to the send screen
  useEffect(
    () => () => {
      orderRequest.current?.abort();
      quoteRequest.current?.abort();
    },
    [],
  );

  // Clears the shown price first, so an older one is never on the Pay button while this loads
  const loadQuote = () => {
    quoteRequest.current?.abort();
    const request = new AbortController();
    quoteRequest.current = request;
    setBoostQuote(null);
    fetchBtcMapBoostQuote(request.signal)
      .then(quote => {
        if (!request.signal.aborted) setBoostQuote(quote);
      })
      .catch(error => {
        if (!request.signal.aborted) setOrderError(formatError(error));
      });
  };

  const openBoost = () => {
    setOrderError(null);
    setMode('boost');
    loadQuote();
  };

  // BTC Map settles boosts over Lightning; AQUA's send flow pays the invoice
  const payInvoice = async (
    order: (signal: AbortSignal) => Promise<string>,
    quotedSats: number,
  ) => {
    // A quick double tap can land before `isOrdering` disables the button; keep only the latest order
    orderRequest.current?.abort();
    const request = new AbortController();
    orderRequest.current = request;
    setIsOrdering(true);
    setOrderError(null);
    try {
      const invoice = await order(request.signal);
      if (request.signal.aborted) return;
      // The Pay button showed `quotedSats`; refuse an invoice for anything else.
      const decoded = validateLightningInvoice(invoice);
      if (!decoded.isValid || decoded.isExpired || decoded.amount !== quotedSats) {
        logger.warn(LOG_TAG, 'Boost invoice does not match the quote', {
          quotedSats,
          invoiceSats: decoded.amount,
        });
        setOrderError(t('btcMapInvoiceMismatch'));
        // The price probably changed; fetch it again so the next Pay can succeed
        loadQuote();
        return;
      }
      setMode('details');
      navigation.navigate(Routes.SEND_ASSET, { assetId: AssetId.LIGHTNING, address: invoice });
    } catch (error) {
      if (!request.signal.aborted) setOrderError(formatError(error));
    } finally {
      if (orderRequest.current === request) {
        orderRequest.current = null;
        setIsOrdering(false);
      }
    }
  };

  const backToDetails = () => {
    orderRequest.current?.abort();
    orderRequest.current = null;
    quoteRequest.current?.abort();
    setIsOrdering(false);
    setMode('details');
  };

  const share = () => {
    const url = `https://btcmap.org/merchant/${place.id}`;
    void Share.share({ message: place.name ? `${place.name}\n${url}` : url });
  };

  const formatAmount = (amount: number) =>
    format.crypto(amount, LIGHTNING_ASSET, undefined, { withTicker: true });
  const name = place.name || t('btcMapUnnamedPlace');
  const boosted = isBtcMapPlaceBoosted(place);
  const outdated =
    !place.verified_at || Date.now() - Date.parse(place.verified_at) > OUTDATED_AFTER_MS;
  const paymentMethods = [
    place['osm:payment:onchain'] === 'yes' && t('btcMapPaymentOnchain'),
    place['osm:payment:lightning'] === 'yes' && t('btcMapPaymentLightning'),
    place['osm:payment:lightning_contactless'] === 'yes' && t('btcMapPaymentContactless'),
  ].filter((label): label is string => !!label);

  const contacts: {
    key: string;
    title: string;
    subtitle?: string;
    icon?: React.ReactNode;
    url: string;
  }[] = [];
  const iconColor = theme.colors.textSecondary;
  if (place.address) {
    contacts.push({
      key: 'address',
      title: t('btcMapDirections'),
      subtitle: place.address,
      icon: <AquaIcon.house size={20} color={iconColor} />,
      url: directionsUrl(place),
    });
  } else {
    contacts.push({
      key: 'address',
      title: t('btcMapDirections'),
      icon: <AquaIcon.map size={20} color={iconColor} />,
      url: directionsUrl(place),
    });
  }
  if (place.phone) {
    contacts.push({
      key: 'phone',
      title: t('btcMapPhone'),
      subtitle: place.phone,
      url: `tel:${place.phone.replace(/\s/g, '')}`,
    });
  }
  if (place.website) {
    contacts.push({
      key: 'website',
      title: t('btcMapWebsite'),
      subtitle: place.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''),
      icon: <AquaIcon.globe size={20} color={iconColor} />,
      url: place.website,
    });
  }
  if (place.email) {
    contacts.push({
      key: 'email',
      title: t('btcMapEmail'),
      subtitle: place.email,
      url: `mailto:${place.email}`,
    });
  }
  if (place.twitter) {
    contacts.push({
      key: 'twitter',
      title: 'X',
      icon: <AquaIcon.twitter size={20} color={iconColor} />,
      url: place.twitter,
    });
  }
  if (place.instagram) {
    contacts.push({
      key: 'instagram',
      title: 'Instagram',
      icon: <AquaIcon.instagram size={20} color={iconColor} />,
      url: place.instagram,
    });
  }
  if (place.facebook) {
    contacts.push({
      key: 'facebook',
      title: 'Facebook',
      icon: <AquaIcon.web size={20} color={iconColor} />,
      url: place.facebook,
    });
  }
  if (place.telegram) {
    contacts.push({
      key: 'telegram',
      title: 'Telegram',
      icon: <AquaIcon.telegram size={20} color={iconColor} />,
      url: place.telegram,
    });
  }
  if (place.line) {
    contacts.push({
      key: 'line',
      title: 'LINE',
      icon: <AquaIcon.web size={20} color={iconColor} />,
      url: place.line,
    });
  }

  const renderHeader = (title: string, onBack?: () => void) => (
    <View style={styles.header}>
      {onBack && (
        <TouchableOpacity
          onPress={onBack}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={t('btcMapBack')}
        >
          <AquaIcon.chevronBack size={24} color={theme.colors.textPrimary} />
        </TouchableOpacity>
      )}
      <View style={styles.headerTitle}>
        <AquaText.subtitleSemiBold text={title} maxLines={2} />
      </View>
      <TouchableOpacity
        onPress={onClose}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel={t('close')}
      >
        <AquaIcon.close size={24} color={theme.colors.textPrimary} />
      </TouchableOpacity>
    </View>
  );

  if (mode === 'boost') {
    return (
      <View style={[styles.sheet, { backgroundColor: theme.colors.surfacePrimary }]}>
        {renderHeader(t('btcMapBoost'), backToDetails)}
        <View style={styles.form}>
          <AquaText.body2
            text={t('btcMapBoostInfo', { name })}
            color={theme.colors.textSecondary}
          />
          {BOOST_OPTIONS.map(({ days, quoteKey }) => (
            <AquaListItem
              key={days}
              title={t('btcMapBoostDays', { days })}
              titleTrailing={boostQuote ? formatAmount(boostQuote[quoteKey]) : undefined}
              selected={boostDays === days}
              onTap={() => setBoostDays(days)}
              iconTrailing={
                boostDays === days ? (
                  <AquaIcon.checkCircle size={20} color={theme.colors.accentBrand} />
                ) : undefined
              }
              showSeparator
            />
          ))}
          {orderError && <AquaText.body2 text={orderError} color={theme.colors.accentDanger} />}
          <AquaButton.primary
            text={
              boostQuote
                ? t('btcMapPayAmount', {
                    amount: formatAmount(
                      boostQuote[BOOST_OPTIONS.find(o => o.days === boostDays)!.quoteKey],
                    ),
                  })
                : t('btcMapLoadingPrice')
            }
            onPress={() =>
              boostQuote &&
              payInvoice(
                signal => orderBtcMapBoost(place.id, boostDays, signal),
                boostQuote[BOOST_OPTIONS.find(o => o.days === boostDays)!.quoteKey],
              )
            }
            disabled={!boostQuote || isOrdering}
            isLoading={isOrdering}
          />
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.sheet, { backgroundColor: theme.colors.surfacePrimary }]}>
      {renderHeader(name)}
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.chips}>
          {boosted && <AquaChip.accent label={t('btcMapBoosted')} compact />}
          {paymentMethods.map(label => (
            <AquaChip.success key={label} label={label} compact />
          ))}
        </View>

        {images.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.photos}
          >
            {images.map(photo => (
              <Image
                key={photo.id}
                source={{ uri: photo.url }}
                style={[styles.photo, { backgroundColor: theme.colors.surfaceSecondary }]}
                resizeMode="cover"
              />
            ))}
          </ScrollView>
        )}

        {!!place.description && (
          <AquaText.body2 text={place.description} color={theme.colors.textSecondary} />
        )}

        <AquaText.caption1
          text={
            place.verified_at
              ? t(outdated ? 'btcMapVerifiedOutdated' : 'btcMapVerifiedOn', {
                  date: formatDate(place.verified_at),
                })
              : t('btcMapNotVerified')
          }
          color={outdated ? theme.colors.accentWarning : theme.colors.textSecondary}
        />

        {!!safeUrl(place.required_app_url) && (
          <TouchableOpacity onPress={() => openUrl(place.required_app_url!)}>
            <AquaText.body2 text={t('btcMapRequiredApp')} color={theme.colors.accentWarning} />
          </TouchableOpacity>
        )}

        {!!place.opening_hours && (
          <AquaListItem
            title={t('btcMapOpeningHours')}
            subtitle={place.opening_hours.replace(/;\s*/g, '\n')}
            iconLeading={<AquaIcon.pending size={20} color={iconColor} />}
            subtitleMaxLines={7}
            showSeparator
          />
        )}

        {contacts
          .filter(contact => safeUrl(contact.url))
          .map(contact => (
            <AquaListItem
              key={contact.key}
              title={contact.title}
              subtitle={contact.subtitle}
              iconLeading={contact.icon}
              iconTrailing={<AquaIcon.externalLink size={16} color={iconColor} />}
              onTap={() => openUrl(contact.url)}
              subtitleMaxLines={2}
              showSeparator
            />
          ))}

        <View style={styles.actions}>
          <AquaButton.secondary
            text={t('btcMapBoost')}
            onPress={openBoost}
            size="small"
            style={styles.action}
          />
          <AquaButton.secondary
            text={t('share')}
            onPress={share}
            size="small"
            style={styles.action}
          />
        </View>

        <AquaText.subtitleSemiBold text={t('btcMapComments')} />
        {comments === null ? (
          <ActivityIndicator color={theme.colors.accentBrand} />
        ) : comments.length === 0 ? (
          <AquaText.body2 text={t('btcMapNoComments')} color={theme.colors.textSecondary} />
        ) : (
          comments.map(comment => (
            <View
              key={comment.id}
              style={[styles.comment, { borderColor: theme.colors.surfaceBorderPrimary }]}
            >
              <AquaText.body2 text={comment.text} />
              <AquaText.caption1
                text={formatDate(comment.created_at)}
                color={theme.colors.textSecondary}
              />
            </View>
          ))
        )}

        <View style={styles.links}>
          <AquaButton.tertiary
            text={t('btcMapOpenPlace')}
            onPress={() => openUrl(`https://btcmap.org/merchant/${place.id}`)}
            size="small"
          />
          {!!safeUrl(place.osm_url) && (
            <AquaButton.tertiary
              text={t('btcMapEditOsm')}
              onPress={() => openUrl(place.osm_url!)}
              size="small"
            />
          )}
        </View>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    maxHeight: '70%',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingTop: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  headerTitle: { flex: 1 },
  content: { paddingHorizontal: 16, paddingBottom: 24, gap: 12 },
  form: { paddingHorizontal: 16, paddingBottom: 24, gap: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  photos: { gap: 8 },
  photo: { width: PHOTO_HEIGHT * 1.4, height: PHOTO_HEIGHT, borderRadius: 8 },
  actions: { flexDirection: 'row', gap: 8 },
  action: { flex: 1 },
  comment: { borderLeftWidth: 2, paddingLeft: 12, gap: 4 },
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
