import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Svg, { Defs, LinearGradient as SvgLinearGradient, Stop, Path } from 'react-native-svg';
import { AquaPrimitiveColors } from '../../../theme/colors';
import { CTA_ARTWORK_DESIGN_WIDTH } from './CtaArtworkFrame';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const ABOUT_BG = require('../../../assets/cta/lbtc-cta-about-bg.png');

const WAVE_BACK_TOP = '#4AD1FB';
const WAVE_BACK_BOTTOM = '#29C1F8';
const WAVE_FRONT_TOP = '#22BDF7';
const WAVE_FRONT_BOTTOM = '#0FA5F3';

const WAVE_BACK_HEIGHT = 77;
const WAVE_FRONT_HEIGHT = 57;
const WAVE_BACK =
  'M-746 8.14544C-738.357 9.57423 -730.509 11.5782 -722.3 14.1053C-708.563 18.3335 -694.827 22.5617 -681.09 23.5144C-668.487 24.3885 -654.124 20.1505 -637.179 15.1507C-615.806 8.84437 -590.326 1.32615 -559.09 1.32615C-536.783 1.32615 -517.65 6.43882 -499.225 11.3622C-471.395 18.7986 -445.182 25.8032 -412.09 14.1053C-357.09 -5.33735 -322.59 -4.80044 -277.09 16.4625C-231.59 37.7254 -194.515 33.7537 -164.251 24.0776C-161.319 23.1405 -158.418 22.1583 -155.537 21.1832C-144.05 17.295 -132.894 13.5185 -121.501 13.1501C-105.532 12.5599 -89.5626 17.9218 -73.5936 23.2837C-61.0624 27.4913 -48.5311 31.6989 -36.0001 33.0303C-20.1513 34.7142 -4.30255 31.7567 11.5462 28.7992C24.1974 26.4384 36.8486 24.0776 49.4998 24.0776C62.6647 24.0776 75.8297 26.6341 88.9946 29.1905C104.33 32.1683 119.665 35.1462 135 34.0836C148.736 33.1317 162.473 28.9073 176.209 24.6829C190.973 20.1426 205.736 15.6024 220.5 15.125C242.3 14.3193 261.122 18.7266 279.899 23.1232C302.988 28.5295 326.007 33.9196 354.409 29.5808C369.759 27.236 384.434 23.4467 398.913 19.7079C433.454 10.789 466.883 2.15706 505.7 14.1053C519.437 18.3335 533.173 22.5617 546.91 23.5144C562.245 24.5779 577.58 21.5974 592.915 18.6169C620.505 13.2545 642.712 13.0608 670.363 18.2253C686.212 21.1855 702.061 24.1456 717.91 22.4602C730.441 21.1276 742.972 16.9162 755.503 12.7049C789.94 1.13146 812.408 1.09298 846.16 13.4995C849.267 14.6418 852.494 15.9191 855.787 17.2229C867.596 21.8976 880.267 26.9135 891.41 27.2741C975.985 27.2741 975.96 29.0645 974.756 114.567C974.594 126.117 974.41 139.194 974.41 154L-746 154V8.14544Z';
const WAVE_FRONT =
  'M-897 8.14544C-889.357 9.57423 -881.509 11.5782 -873.3 14.1053C-859.563 18.3335 -845.827 22.5617 -832.09 23.5144C-819.487 24.3885 -805.124 20.1505 -788.179 15.1507C-766.806 8.84437 -741.326 1.32615 -710.09 1.32615C-687.783 1.32615 -668.65 6.43882 -650.225 11.3622C-622.395 18.7986 -596.182 25.8032 -563.09 14.1053C-508.09 -5.33735 -473.59 -4.80044 -428.09 16.4625C-382.59 37.7254 -345.515 33.7537 -315.251 24.0776C-312.319 23.1405 -309.418 22.1583 -306.537 21.1832C-295.05 17.295 -283.894 13.5185 -272.501 13.1501C-256.532 12.5599 -240.563 17.9218 -224.594 23.2837C-212.062 27.4913 -199.531 31.6989 -187 33.0303C-171.151 34.7142 -155.303 31.7567 -139.454 28.7992C-126.803 26.4384 -114.151 24.0776 -101.5 24.0776C-88.3353 24.0776 -75.1703 26.6341 -62.0054 29.1905C-46.6703 32.1683 -31.3353 35.1462 -16.0003 34.0836C-2.26385 33.1317 11.4726 28.9073 25.209 24.6829C39.9725 20.1426 54.736 15.6024 69.4996 15.125C91.3 14.3193 110.122 18.7266 128.899 23.1232C151.988 28.5295 175.007 33.9196 203.409 29.5808C218.759 27.236 233.434 23.4467 247.913 19.7079C282.454 10.789 315.883 2.15706 354.7 14.1053C368.437 18.3335 382.173 22.5617 395.91 23.5144C411.245 24.5779 426.58 21.5974 441.915 18.6169C469.505 13.2545 491.712 13.0608 519.363 18.2253C535.212 21.1855 551.061 24.1456 566.91 22.4602C579.441 21.1276 591.972 16.9162 604.503 12.7049C638.94 1.13146 661.408 1.09298 695.16 13.4995C698.267 14.6418 701.494 15.9191 704.787 17.2229C716.596 21.8976 729.267 26.9135 740.41 27.2741C824.985 27.2741 824.96 29.0645 823.756 114.567C823.594 126.117 823.41 139.194 823.41 154L-897 154V8.14544Z';

interface LbtcCardBackgroundProps {
  variant: 'about' | 'waves';
}

const AboutBackground: React.FC = () => (
  <Image source={ABOUT_BG} style={styles.aboutBg} resizeMode="cover" />
);

const WavesBackground: React.FC = () => (
  <View style={StyleSheet.absoluteFill}>
    <LinearGradient
      colors={[AquaPrimitiveColors.aquaBlue100, AquaPrimitiveColors.aquaBlue200]}
      style={StyleSheet.absoluteFill}
    />
    <Svg
      style={styles.waveBack}
      viewBox={`0 0 ${CTA_ARTWORK_DESIGN_WIDTH} ${WAVE_BACK_HEIGHT}`}
      preserveAspectRatio="none"
      pointerEvents="none"
    >
      <Defs>
        <SvgLinearGradient
          id="ctaWaveBack"
          gradientUnits="userSpaceOnUse"
          x1="0"
          y1="0"
          x2="0"
          y2={WAVE_BACK_HEIGHT}
        >
          <Stop offset="0" stopColor={WAVE_BACK_TOP} />
          <Stop offset="1" stopColor={WAVE_BACK_BOTTOM} />
        </SvgLinearGradient>
      </Defs>
      <Path d={WAVE_BACK} fill="url(#ctaWaveBack)" />
    </Svg>
    <Svg
      style={styles.waveFront}
      viewBox={`0 0 ${CTA_ARTWORK_DESIGN_WIDTH} ${WAVE_FRONT_HEIGHT}`}
      preserveAspectRatio="none"
      pointerEvents="none"
    >
      <Defs>
        <SvgLinearGradient
          id="ctaWaveFront"
          gradientUnits="userSpaceOnUse"
          x1="0"
          y1="0"
          x2="0"
          y2={WAVE_FRONT_HEIGHT}
        >
          <Stop offset="0" stopColor={WAVE_FRONT_TOP} />
          <Stop offset="1" stopColor={WAVE_FRONT_BOTTOM} />
        </SvgLinearGradient>
      </Defs>
      <Path d={WAVE_FRONT} fill="url(#ctaWaveFront)" />
    </Svg>
  </View>
);

export const LbtcCardBackground: React.FC<LbtcCardBackgroundProps> = ({ variant }) =>
  variant === 'about' ? <AboutBackground /> : <WavesBackground />;

const styles = StyleSheet.create({
  aboutBg: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    // Fabric can keep intrinsic image width unless size is explicit.
    width: '100%',
    height: '100%',
  },
  waveBack: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: WAVE_BACK_HEIGHT,
  },
  waveFront: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: WAVE_FRONT_HEIGHT,
  },
});
