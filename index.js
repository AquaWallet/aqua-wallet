/**
 * @format
 */

// Must stay first: libraries reached further down (uint8array-tools, via bitcoinjs-lib)
// construct TextEncoder/TextDecoder while their own module body runs.
import './src/polyfills/textCodec';

import './src/polyfills/processVersion';

// Polyfill Node.js modules for React Native
// Required by bitcoinjs-lib, liquidjs-lib, @scure/* libraries
import { Buffer } from 'buffer';
import crypto from 'react-native-quick-crypto';
import { Readable } from 'readable-stream';
import { EventEmitter } from 'events';

global.Buffer = Buffer;
global.crypto = crypto;
global.Readable = Readable;
global.EventEmitter = EventEmitter;

// Process polyfill
if (typeof global.process === 'undefined') {
  global.process = { env: {} };
}

// Initialize bitcoinjs-lib ECC so Taproot (bc1p…) addresses validate (#403).
import { initBitcoinEcc } from './src/services/address/initBitcoinEcc';

initBitcoinEcc();

// Initialize i18n before the app renders so translations are ready on first paint
// and the bound `t` works in any code that runs after startup.
import './src/i18n';

import { AppRegistry } from 'react-native';
import App from './App';
import { name as appName } from './app.json';

AppRegistry.registerComponent(appName, () => App);
