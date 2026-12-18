module.exports = {
  presets: ['@react-native/babel-preset'],
  plugins: [
    '@babel/plugin-transform-export-namespace-from',
    '@babel/plugin-transform-class-static-block',
    'inline-dotenv',
    // react-native-worklets/plugin (reanimated 4) MUST be listed LAST.
    'react-native-worklets/plugin',
  ],
};
