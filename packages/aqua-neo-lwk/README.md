# aqua-neo-lwk

Liquid Wallet Kit (LWK) React Native bindings for AquaNeo. Replaces the third-party
`lwk-rn` npm package (issue #398) so the LWK native build + API surface are under our control.

It is an **owned `uniffi-bindgen-react-native` (ubrn)** build of Blockstream's high-level
`lwk_bindings` crate (the UniFFI layer over `lwk_wollet` / `lwk_signer` / `lwk_common`). ubrn
exposes the LWK Rust objects to JS via JSI, so the app keeps the fine-grained object API
(`new Wollet()`, `signer.sign(pset)`, …) and `src/services/lwk/LwkService.ts` is unchanged apart
from importing `aqua-neo-lwk` instead of `lwk-rn`.

On top of the upstream crate we inject three owned Rust modules (re-applied on every checkout,
see the table below):

- `payjoin/wollet_payjoin.rs` — `Wollet.buildPayjoinTx` for SideSwap Taxi (#56/#416);
- `asyncs/asyncs.rs` — `*Async` wrappers (`fullScanAsync`, `broadcastAsync`, `signAsync`,
  `createWolletAsync`, batched `utxosFlatAsync`, atomic `buildTaxiTxAsync`, …) that run the
  blocking LWK calls on tokio's blocking pool and surface as JS Promises, keeping the JS
  thread free during network/disk-heavy operations. The sync bindings remain available but
  the app's `LwkService` uses the async ones for everything heavy.
- `chipsweep/chipsweep.rs`: `Wollet.buildChipSweepTxAsync` sweeps a Bitcoin Chip's explicit
  Liquid outputs to a confidential Liquid address in one blocking task; this wallet's L-BTC pays
  the fee.

## Layout

| Path | Committed? | What |
|---|---|---|
| `fetch-lwk.sh` | yes | Clones `Blockstream/lwk@bindings_0.20.0` (the tag is checked against a pinned commit), renames the `lwk_bindings` crate → `lwk` (built in place inside its workspace) |
| `ubrn.config.yaml`, `uniffi.toml` | yes | ubrn config |
| `react-native.config.js` | yes | Android autolink config — points the build at the ubrn-generated JNI CMakeLists (`generated/jni/CMakeLists.txt`) |
| `scripts/apply-rn82-fbjni-fix.mjs` | yes | Post-generate RN 0.82 fbjni CallInvoker fix (see below) |
| `payjoin/` | yes | SideSwap Taxi injection: `wollet_payjoin.rs` + `apply-payjoin.sh` (run by `fetch-lwk.sh`) |
| `asyncs/` | yes | Async wrappers injection: `asyncs.rs` + `apply-asyncs.sh` (run by `fetch-lwk.sh` after payjoin) |
| `chipsweep/` | yes | Chip sweep injection: `chipsweep.rs` + `apply-chipsweep.sh` (run by `fetch-lwk.sh` after asyncs) |
| `src/`, `cpp/`, `android/` (java/CMake/gradle), `ios/` (generated/.mm), `*.podspec` | yes | ubrn-generated bindings + scaffolding |
| `rust_modules/` | no (gitignored) | Fetched LWK source |
| `android/src/main/jniLibs/*/liblwk.a`, `*.xcframework` | no (fetched) | Native Rust static libs — via `pnpm fetch:native` |

## Build (local)

```sh
pnpm --filter aqua-neo-lwk ubrn:checkout            # fetch lwk_bindings (bindings_0.20.0)
ANDROID_NDK_HOME=$HOME/Library/Android/sdk/ndk/27.1.12297006 \
  pnpm --filter aqua-neo-lwk ubrn:android           # build liblwk.a (4 ABIs) + generate + fbjni fix
IPHONEOS_DEPLOYMENT_TARGET=15.5 \
  pnpm --filter aqua-neo-lwk ubrn:ios               # build xcframework + generate (macOS)
```

### Gotchas (verified against the upstream lwk-rn build)

- **RN 0.82 fbjni:** ubrn &lt; 0.30 (we pin 0.29.3-1) generates an Android `cpp-adapter.cpp` that
  reflects into `CallInvokerHolder.mHybridData`, which no longer exists in RN 0.82. `ubrn:android`
  auto-runs `scripts/apply-rn82-fbjni-fix.mjs` to rewrite it with the fbjni `wrap_alias()->cthis()`
  accessor. Re-run `pnpm --filter aqua-neo-lwk fbjni-fix` if you regenerate manually. ubrn fixed this
  upstream in 0.30, but that needs a uniffi ≥0.30 LWK which Blockstream doesn't ship (lwk caps at
  uniffi 0.29.4), so the script stays until LWK moves to uniffi ≥0.30 (or we fork it).
- **cargo-ndk 3.x only:** ubrn drives `cargo ndk … --no-strip`; cargo-ndk 4.x removed that flag.
  `cargo install cargo-ndk --version 3.5.4`.
- **iOS `IPHONEOS_DEPLOYMENT_TARGET`:** set it (e.g. `15.5`) or the LWK/TLS C deps fail to link
  with `___chkstk_darwin`.

## Publishing the native artifacts

Built + published by the **Publish Native Libs** GitHub Action (`.github/workflows/publish-native-libs.yml`,
`lwk-android` / `lwk-ios` jobs) to a `native-libs-<tag>` release; paste the printed sha256s into
`scripts/native-libs.manifest.json`. `pnpm fetch:native` then installs them here.

The `lwk-android` job also runs the injected modules' tests and uploads the regenerated bindings as
the `lwk-bindings-<tag>` artifact. Commit its four files (`src/generated/`, `cpp/generated/`)
together with the manifest pin, from the same run: bindings and libs built from different Rust
APIs fail to link or throw `ApiChecksumMismatch` at startup. Run prettier
over `src/generated/` first (the runner has none) and leave the C++ as uploaded, since a
clang-format of another version reflows hundreds of unrelated lines.
