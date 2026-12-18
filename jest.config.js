module.exports = {
  preset: '@react-native/jest-preset',
  setupFiles: ['react-native-gesture-handler/jestSetup'],
  setupFilesAfterEnv: ['<rootDir>/__tests__/kit/setup.ts'],
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/__tests__/kit/', '\\.helper\\.ts$'],
  clearMocks: true,
  transformIgnorePatterns: [
    'node_modules/(?!(\\.pnpm/[^/]+/node_modules/)?((jest-)?react-native|react-native-safe-area-context|react-native-reanimated|react-native-worklets|react-native-gesture-handler|react-native-system-navigation-bar|@react-navigation|@react-native(-community)?|@noble|@scure|@bitcoinerlab|uint8array-tools|bitcoinjs-lib|bs58|bs58check|base-x|bech32|valibot|bip174|varuint-bitcoin)/)',
  ],
  moduleNameMapper: {
    '\\.svg$': '<rootDir>/__mocks__/svg.js',
    // The package maps the subpath through its `exports`; jest-resolve needs the file itself.
    '^@scure/bip39/wordlists/english\\.js$': require.resolve('@scure/bip39/wordlists/english.js'),
  },
  collectCoverageFrom: ['src/services/**/*.ts', '!src/services/**/index.ts'],
  coverageReporters: ['text-summary', 'lcov'],
  reporters: [
    'default',
    [
      'jest-junit',
      {
        outputDirectory: 'reports',
        outputName: 'junit.xml',
        classNameTemplate: '{classname}',
        titleTemplate: '{title}',
      },
    ],
  ],
};
