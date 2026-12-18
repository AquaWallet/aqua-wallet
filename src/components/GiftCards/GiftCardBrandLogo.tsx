import React, { useEffect, useState } from 'react';
import { View, Image, StyleSheet, StyleProp, ViewStyle, type ImageStyle } from 'react-native';
import { AquaText } from '../Text/AquaText';
import type { GiftCardImageCrop, GiftCardImageShape } from '../../services';
import { useAquaTheme } from '../../theme/theme';

const DEFAULT_MONOGRAM_SIZE = 18;
export const GIFT_CARD_LOGO_ASPECT_RATIO = 1.635;

const percent = (fraction: number) => `${fraction * 100}%` as const;

/**
 * Like `cover`, but for the crop instead of the whole image: the crop fills the frame, centred.
 * In percentages of a `GIFT_CARD_LOGO_ASPECT_RATIO` frame, so nothing waits on a layout pass.
 */
function croppedImageStyle(crop: GiftCardImageCrop): ImageStyle {
  const width = Math.max(
    1 / crop.width,
    crop.sourceAspectRatio / (crop.height * GIFT_CARD_LOGO_ASPECT_RATIO),
  );
  const height = (width * GIFT_CARD_LOGO_ASPECT_RATIO) / crop.sourceAspectRatio;
  return {
    position: 'absolute',
    width: percent(width),
    height: percent(height),
    left: percent((1 - crop.width * width) / 2 - crop.x * width),
    top: percent((1 - crop.height * height) / 2 - crop.y * height),
  };
}

interface GiftCardBrandLogoProps {
  name: string;
  imageUrl?: string;
  /** Defaults to `square`, which fits the image inside the swatch. */
  imageShape?: GiftCardImageShape;
  imageCrop?: GiftCardImageCrop;
  style?: StyleProp<ViewStyle>;
  monogramSize?: number;
}

export const GiftCardBrandLogo: React.FC<GiftCardBrandLogoProps> = ({
  name,
  imageUrl,
  imageShape = 'square',
  imageCrop,
  style,
  monogramSize = DEFAULT_MONOGRAM_SIZE,
}) => {
  const { theme } = useAquaTheme();
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => setImageFailed(false), [imageUrl]);
  const showImage = !!imageUrl && !imageFailed;
  const monogram = name.trim().charAt(0).toUpperCase() || '?';

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.surfaceSecondary }, style]}>
      {showImage ? (
        <Image
          source={{ uri: imageUrl }}
          style={imageCrop ? croppedImageStyle(imageCrop) : StyleSheet.absoluteFill}
          resizeMode={imageShape === 'wide' ? 'cover' : 'contain'}
          onError={() => setImageFailed(true)}
        />
      ) : (
        <AquaText.h4SemiBold
          text={monogram}
          style={{ color: theme.colors.textPrimary, fontSize: monogramSize }}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
