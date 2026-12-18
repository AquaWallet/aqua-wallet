/* eslint-disable @typescript-eslint/no-require-imports */
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

const defaultConfig = getDefaultConfig(__dirname);

// The worklets Babel plugin (react-native-worklets/plugin, used by reanimated) emits code that
// only the matching worklets runtime understands, but Metro's transform cache key does not see
// the plugin's version. After a worklets upgrade the cache serves every 'worklet' file in its
// old shape and the app red-boxes at start ("iterator method is not callable"). Keying the cache
// on the worklets version makes the upgrade invalidate it.
const workletsVersion = require('react-native-worklets/package.json').version;

/** Paths Metro should not crawl/watch (build artifacts, VCS, IDE). */
const nativeBuildBlockList = [
  /android\/.*\/build\/.*/,
  /android\/build\/.*/,
  /android\/\.gradle\/.*/,
  /ios\/build\/.*/,
  /ios\/Pods\/.*/,
  /node_modules\/.*\/android\/build\/.*/,
  /\.git\/.*/,
  /\.cursor\/.*/,
];

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro
 *
 * @type {import('metro-config').MetroConfig}
 */
const config = {
  cacheVersion: `worklets-${workletsVersion}`,
  resolver: {
    blockList: [defaultConfig.resolver.blockList, ...nativeBuildBlockList],
    assetExts: defaultConfig.resolver.assetExts.filter(ext => ext !== 'svg'),
    sourceExts: [...defaultConfig.resolver.sourceExts, 'svg'],
    // Node.js polyfills for crypto libraries (bitcoinjs-lib, liquidjs-lib)
    extraNodeModules: {
      crypto: require.resolve('react-native-quick-crypto'),
      stream: require.resolve('readable-stream'),
      buffer: require.resolve('buffer'),
      events: require.resolve('events'),
      // Disable unused Node.js modules
      fs: false,
      http: false,
      https: false,
      net: false,
      tls: false,
      zlib: false,
    },
  },
  transformer: {
    babelTransformerPath: require.resolve('react-native-svg-transformer'),
    getTransformOptions: async () => ({
      transform: {
        experimentalImportSupport: false,
        inlineRequires: true,
      },
    }),
  },
};

module.exports = mergeConfig(defaultConfig, config);
