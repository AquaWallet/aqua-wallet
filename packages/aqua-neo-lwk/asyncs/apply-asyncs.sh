#!/bin/sh
# Inject the async (off-JS-thread) LWK wrappers into the freshly-fetched lwk_bindings crate.
#
# fetch-lwk.sh wipes rust_modules/ on every run; this script re-applies asyncs.rs after each
# checkout — same mechanism as payjoin/apply-payjoin.sh. Idempotent; safe to run repeatedly.
# MUST run AFTER apply-payjoin.sh: build_taxi_tx_async calls the payjoin module's
# build_payjoin_tx.
#
# tokio note: asyncs.rs uses `tokio::task::spawn_blocking`. lwk_bindings already carries tokio
# as an optional dep enabled by the default "lightning" feature (and lwk_wollet unifies in
# rt-multi-thread unconditionally on non-wasm), so no dependency change is needed — ubrn builds
# with default features. If upstream ever drops the default, cargo check fails loudly here.
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
BINDINGS_DIR="$SCRIPT_DIR/../rust_modules/lwk/lwk_bindings"
LIB_RS="$BINDINGS_DIR/src/lib.rs"
CARGO_TOML="$BINDINGS_DIR/Cargo.toml"

if [ ! -d "$BINDINGS_DIR" ]; then
  echo "✗ apply-asyncs: $BINDINGS_DIR not found — run fetch-lwk.sh first." >&2
  exit 1
fi

if [ ! -f "$BINDINGS_DIR/src/wollet_payjoin.rs" ]; then
  echo "✗ apply-asyncs: payjoin module missing — apply-payjoin.sh must run first." >&2
  exit 1
fi

# 1. Copy the module (unconditional overwrite -> always the latest version).
cp "$SCRIPT_DIR/asyncs.rs" "$BINDINGS_DIR/src/asyncs.rs"

# 2. Declare the module in lib.rs (append; private mod is enough — uniffi proc-macros
#    register into the global scaffolding regardless of Rust visibility).
if ! grep -q '^mod asyncs;' "$LIB_RS"; then
  printf '\n// Async wrappers — injected by asyncs/apply-asyncs.sh\nmod asyncs;\n' >> "$LIB_RS"
fi

# 3. uniffi's `async_runtime = "tokio"` needs the uniffi crate's "tokio" cargo feature.
#    Upstream pins `uniffi = { version = "=0.29.4", features = ["bindgen-tests"] }` in
#    [dependencies] — add "tokio" to that list (idempotent; the [build-dependencies] uniffi
#    line has a different feature list and is not touched).
if ! grep -q '^uniffi = .*"tokio"' "$CARGO_TOML"; then
  sed -i.bak 's/^uniffi = { version = "=0\.29\.4", features = \["bindgen-tests"\] }/uniffi = { version = "=0.29.4", features = ["bindgen-tests", "tokio"] }/' "$CARGO_TOML" \
    && rm -f "$CARGO_TOML.bak"
fi
if ! grep -q '^uniffi = .*"tokio"' "$CARGO_TOML"; then
  echo "✗ apply-asyncs: failed to add the \"tokio\" feature to the uniffi dependency line" >&2
  echo "  (upstream Cargo.toml shape changed — update the sed above)." >&2
  exit 1
fi

echo "✓ apply-asyncs: injected asyncs.rs + mod + uniffi tokio feature into lwk_bindings"
