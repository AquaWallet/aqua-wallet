# Development

## Prerequisites

- Node.js at the version in `engines` in [`package.json`](package.json), and pnpm through Corepack
  (`corepack enable`; `packageManager` pins its version)
- Android: Android Studio, JDK 17 and the Android NDK
- iOS (macOS only): Xcode, CocoaPods and Ruby
- Native libraries: Rust (`rustup`), Docker (for GDK on Android) and, for LWK,
  [`uniffi-bindgen-react-native`](https://github.com/jhugman/uniffi-bindgen-react-native) with
  `cargo-ndk` 3.x

`nix develop` (from [`flake.nix`](flake.nix)) gives a shell with pinned Node, JDK 17 and Android SDK/NDK.

## Setup

```bash
pnpm install
```

### Native libraries

The app links three native libraries that are not committed. Build them from the sources in this
repository; each folder's README has the details:

| Library | Source | Android | iOS (macOS) |
|---------|--------|---------|-------------|
| GDK (Bitcoin and Liquid wallet) | [`rust-gdk/`](rust-gdk/) | `bash rust-gdk/build-android.sh <abi>` per ABI, then copy `out/jniLibs/<abi>/libgreen_gdk_java.so` to `android/app/src/main/jniLibs/<abi>/` | `bash rust-gdk/build-ios.sh`, then copy `out/ios/libgreen_gdk_full.a` to `ios/` |
| Boltz swaps | [`rust-boltz/`](rust-boltz/) | `bash rust-boltz/build-android.sh` | `bash rust-boltz/build-ios.sh` |
| LWK (Liquid Wallet Kit) | [`packages/aqua-neo-lwk/`](packages/aqua-neo-lwk/) | `pnpm --filter aqua-neo-lwk ubrn:checkout`, then `ubrn:android` | `ubrn:checkout`, then `ubrn:ios` |

`pnpm fetch:native` and the checks that `pnpm android` and `pnpm ios` run first download and verify
prebuilt copies from a release that is not public. With self-built libraries, start the app with
`pnpm exec react-native` as shown below, which skips those checks.

## Run the app from source

```bash
pnpm start                                                # Metro bundler
pnpm exec react-native run-android --appIdSuffix debug    # Android
pnpm ios:pod-install                                      # iOS, once and after native changes
pnpm exec react-native run-ios --device                   # iOS
```

iOS builds run on a physical device only: the GDK static library has no simulator slice.

## Checks

```bash
pnpm lint
pnpm typecheck
pnpm test
```

Plugin API documentation is in [`docs/plugins/`](docs/plugins/index.md).
