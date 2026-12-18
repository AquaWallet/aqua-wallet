# SideSwap Taxi (payjoin) — LWK additions

This directory carries the payjoin support that our in-house `lwk` build layers on top of
Blockstream's `lwk_bindings`. It exists so SideSwap **Taxi** (pay Liquid fees in L-USDt instead of
L-BTC — issue #56) has the one native primitive it needs, while surviving future LWK re-checkouts.

`fetch-lwk.sh` fetches `lwk_bindings` into `rust_modules/` (gitignored) and **wipes it on every
run**. So these files live here, outside `rust_modules/`, and are re-injected after each checkout by
`apply-payjoin.sh` (which `fetch-lwk.sh` calls as its final step).

## What it adds

One method on the bindings' `Wollet`:

```
buildPayjoinTx(sats: bigint, outAddress: string, asset: string, sendAll: boolean): PayjoinTx
// PayjoinTx { pset: string; networkFee: bigint; assetFee: bigint;
//             unblindedOutputs: PayjoinTxOutSecrets[] }
// PayjoinTxOutSecrets { value: bigint; valueBf: string; asset: string; assetBf: string }
```

The fund-critical work (coin selection, the SideSwap `/payjoin` Start/Sign round-trip, the blinded
coin-join PSET, and merging the server's signatures) stays in the audited `sideswap_payjoin` crate.
`buildPayjoinTx` returns a blinded, server-signed PSET. Nothing signs it directly: `asyncs.rs`
completes it in `finish_taxi_tx`, which checks what the wallet would lose before `Signer.sign`
(TS: `buildTaxiTxAsync`). Taxi orchestration/UX is
**not** implemented here — this only exposes the capability.

## Files

| File | Purpose |
|------|---------|
| `wollet_payjoin.rs` | uniffi module: `build_payjoin_tx` + `PayjoinTx` / `PayjoinTxOutSecrets`. Copied to `lwk_bindings/src/`. |
| `Cargo.additions.toml` | `sideswap_types`/`sideswap_common`/`sideswap_payjoin` (git rev `3271be0b`) + `anyhow`, merged into `lwk_bindings/Cargo.toml`. |
| `apply-payjoin.sh` | Idempotent injector. Copies the module, adds `mod wollet_payjoin;` to `lib.rs`, merges the deps. |

## Provenance / versions

Near-verbatim port of `build_payjoin_tx` + `move_payjoin_signatures` from the Flutter `lwk` package
(`SatoshiPortal/lwk-dart@c010b2b9`, v0.4.0, `rust/src/api/wallet.rs`). That fork pins sideswap_rust
at rev `3722a83` (LWK 0.18). We pin `3271be0b`, SideSwap's move to LWK 0.20 and `elements` 0.27,
the versions our `lwk_bindings` (tag `bindings_0.20.0`) is on; `sideswap_payjoin` itself is
unchanged between the two revisions.

Adaptations for `lwk_bindings`: reach the inner wallet via `Wollet::inner_wollet()` (not the fork's
`get_wallet()`); derive the network from `wallet.network()` instead of a parameter; expose via uniffi
proc-macros (there is no `lwk.udl`).

⚠️ Do **not** use the stale hosted `lwk-0.2.2` (pub cache) or the old sideswap rev `f81c508` — both
predate the current API (`unblinded_outputs`, `sideswap_types::network`, `Utxo.wallet_type`,
closure-based `create_payjoin`, `tx_secrets`).

## Regenerate / build

```sh
pnpm --filter aqua-neo-lwk ubrn:checkout          # fetch lwk + inject payjoin (calls apply-payjoin.sh)

# Gate: confirm it compiles before building native libs. This is where an LWK or sideswap bump
# that leaves the two on different `elements` versions would surface first.
( cd rust_modules/lwk/lwk_bindings && cargo check )

ANDROID_NDK_HOME=... pnpm --filter aqua-neo-lwk ubrn:android   # native libs + regenerate bindings + fbjni fix
IPHONEOS_DEPLOYMENT_TARGET=15.5 pnpm --filter aqua-neo-lwk ubrn:ios   # xcframework + regenerate bindings
# Confirm buildPayjoinTx / PayjoinTx / PayjoinTxOutSecrets appear in src/generated/lwk.ts, then commit
# the regenerated bindings. Publish native libs (publish-native-libs.yml) and update
# scripts/native-libs.manifest.json (lwk-android/lwk-ios sha256 + tag).
```

### Gotchas
- **`IPHONEOS_DEPLOYMENT_TARGET=15.5`** is required for the iOS build. sideswap pulls TLS (`ring`) +
  secp256k1-zkp, which emit `___chkstk_darwin` (iOS ≥12 only); without the floor the link fails with
  `Undefined symbols: ___chkstk_darwin`. `--and-generate` runs only after a successful build, so a
  stale `lwk.ts` (missing `buildPayjoinTx`) means the build didn't finish.
- **cargo-ndk must stay 3.x** — `ubrn:android` uses `cargo ndk … --no-strip`, and cargo-ndk 4.x
  removed `--no-strip`.
- **When the sideswap rev moves:** re-check the weight model that
  `src/services/swap/sideswap/payjoin/SideswapPayjoinService.ts` mirrors from it, and the bound in
  `finish_taxi_tx` (`asyncs.rs`), which mirrors its coin selection with no slack.
