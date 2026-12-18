# Boltz UniFFI Bindings

This crate provides React Native bindings for Boltz submarine swaps using UniFFI.

It wraps the `boltz-client` Rust crate (same as the Flutter `boltz` package) and exposes
a high-level API for:

- **Submarine swaps**: L-BTC → Lightning (user sends L-BTC, Boltz pays invoice)
- **Reverse swaps**: Lightning → L-BTC (user pays invoice, receives L-BTC)
- **Cooperative (MuSig2) claim/refund**: More efficient keypath spending
- **Non-cooperative (scriptpath) claim/refund**: Fallback when cooperative fails

## Architecture

```
React Native (TypeScript)
        ↓
  Native Module (Kotlin/Swift)
        ↓
  UniFFI Generated Bindings
        ↓
  boltz-uniffi (this crate)
        ↓
  boltz-client (SatoshiPortal/boltz-rust)
```

## Building

CI builds the libraries and the bindings together: the `publish-native-libs` workflow
(`build_boltz` input) uploads `boltz-android-<tag>.tar.gz` and `boltz-ios-<tag>.tar.gz` to the
`native-libs-<tag>` release, and the regenerated Kotlin and Swift bindings as the
`boltz-bindings-android-<tag>` and `boltz-bindings-ios-<tag>` artifacts. Pin the tarballs in
`scripts/native-libs.manifest.json` and commit the bindings in the same change: the bindings
embed the uniffi contract version and the API checksums of the build they came from, so libs
and bindings from different uniffi versions fail at the first call.

### Prerequisites

1. Rust toolchain: `curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh`
2. Android NDK: Currently hardcoded for a specific NDK version, relies on `ANDROID_HOME` env variable
3. iOS: Xcode with command line tools

### Android

```bash
./build-android.sh
```

This will:
1. Build the library for all Android architectures (arm64-v8a, armeabi-v7a, x86, x86_64)
2. Copy `.so` files to `android/app/src/main/jniLibs/`
3. Generate Kotlin bindings in `android/app/src/main/java/uniffi/boltz_uniffi/`

### iOS

```bash
./build-ios.sh
```

This will:
1. Build universal framework for iOS (arm64, simulator)
2. Copy framework to `ios/`
3. Generate Swift bindings

## Error Handling

All errors are wrapped in `BoltzError`:

- `NetworkError`: Connection/electrum issues
- `ApiError`: Boltz API errors
- `InvalidInput`: Bad parameters
- `SigningError`: MuSig2/signature issues
- `BroadcastError`: Transaction broadcast failed
- `SwapError`: General swap logic errors
- `SerializationError`: JSON encode/decode issues

## Usage Examples

The following source files demonstrate how to integrate and use the boltz-uniffi library:

### TypeScript Layer

| File | Purpose |
|------|---------|
| `src/services/swap/lightning/NativeBoltzUniffi.ts` | TypeScript interface to the native module |
| `src/services/swap/lightning/LnSwapNativeService.ts` | High-level service wrapping native calls |
| `src/services/swap/lightning/LnSwapTransaction.ts` | Lockup-transaction parsing and Taproot helpers |
| `src/services/swap/lightning/LnSwapClient.ts` | Provider REST client (pairs, status) |
| `src/services/swap/lightning/LnSwapKeyStorage.ts` | Secure storage for swap keys |
| `src/services/swap/lightning/LnSwapTypes.ts` | TypeScript type definitions |
| `src/services/swap/lightning/LnSwapConfig.ts` | Fee, limit and socket defaults (hosts come from the setup config) |
| `src/services/swap/lightning/LnSwapSocket.ts` | WebSocket client for swap status updates |
| `src/services/swap/providers/LightningSwapProvider.ts` | Swap provider implementation using the native service |

### Android (Kotlin)

| File | Purpose |
|------|---------|
| `android/app/src/main/java/io/aquawallet/boltz/AquaBoltzUniffiModule.kt` | React Native native module exposing UniFFI bindings |
| `android/app/src/main/java/io/aquawallet/boltz/AquaBoltzPackage.kt` | React Native package registration |
| `android/app/src/main/java/uniffi/boltz_uniffi/` | Auto-generated UniFFI Kotlin bindings |

### iOS (Swift)

| File | Purpose |
|------|---------|
| `ios/AquaNeo/Boltz-Bridging-Header.h` | Objective-C bridging header |
| `ios/BoltzUniffi.swift` | Swift native module (when implemented) |

## Notes

- The MuSig2 cooperative signing is handled internally by `boltz-client`
- If cooperative signing fails, call with `tryCooperate = false` to use scriptpath
- Always store swap data securely (contains private keys)
- The preimage for reverse swaps is generated locally and must be saved
