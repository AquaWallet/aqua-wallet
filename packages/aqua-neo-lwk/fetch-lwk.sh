#!/bin/sh
# Fetch the Blockstream LWK bindings crate that our LWK native build is based on.
#
# We OWN this build: we pin the repo + tag here, fetch the high-level `lwk_bindings` crate
# (the UniFFI layer over lwk_wollet/lwk_signer/lwk_common), rename the crate to `lwk` (so the
# native lib is `liblwk.a` and the generated TS namespace is `lwk`), and let ubrn build it.
#
# SideSwap Taxi (#56): after checkout we inject `payjoin/wollet_payjoin.rs` (build_payjoin_tx) via
# payjoin/apply-payjoin.sh (called at the end of this script). Those sources live outside
# rust_modules/ so they survive the wipe-and-re-clone below.
#
# Pinned to bindings_0.20.0 (uniffi 0.29.4), paired with ubrn 0.29.3-1 (uniffi 0.29.3 — same minor,
# checksum-compatible). The RN 0.82 fbjni cpp-adapter fix (scripts/apply-rn82-fbjni-fix.mjs) is still
# required: ubrn only fixed it upstream in 0.30, which needs a uniffi ≥0.30 lwk that doesn't exist.
#
# rust_modules/ is gitignored and re-created from scratch on every run.
set -e

REPO=https://github.com/Blockstream/lwk
TAG=bindings_0.20.0
# Upstream can move a tag, so the build stops unless $TAG still names this commit. Bump both together.
COMMIT=1f484030a0dc25ee65a12b149d8a2705fb6f69c9

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

rm -rf rust_modules
mkdir -p rust_modules
cd rust_modules

git clone "$REPO"
cd lwk
git checkout "$TAG"
if [ "$(git rev-parse HEAD)" != "$COMMIT" ]; then
  echo "✗ $TAG is at $(git rev-parse HEAD), expected $COMMIT" >&2
  exit 1
fi
cd ..

# Build lwk_bindings IN PLACE inside its cloned workspace. As of bindings_0.18.0 the crate inherits
# its dependencies from the workspace root (`elements.workspace = true`, etc.) and relies on the
# root's `[patch.crates-io]` + `[profile.release-smaller]`, so it can no longer be moved out as a
# standalone crate (cargo errors with "failed to find a workspace root"). ubrn builds only the
# `lwk_bindings` member and its dependency closure, not the whole workspace.
#
# Rename only the package name lwk_bindings -> lwk. The `[lib] name` is already `lwk` (→ `liblwk.a`
# and the `lwk` UniFFI namespace); the size-optimised release-smaller profile already exists at the
# workspace root, so neither needs to be added here anymore. The crate's dev-dependency on itself
# (for its test_env feature) is renamed too.
if [ "$(uname -s)" = "Darwin" ]; then
  sed -i '' -e 's/name = "lwk_bindings"/name = "lwk"/g' -e 's/^lwk_bindings = { path = "\."/lwk = { path = "."/' lwk/lwk_bindings/Cargo.toml
else
  sed -i -e 's/name = "lwk_bindings"/name = "lwk"/g' -e 's/^lwk_bindings = { path = "\."/lwk = { path = "."/' lwk/lwk_bindings/Cargo.toml
fi

echo "✓ Fetched lwk ($TAG) into rust_modules/lwk (lwk_bindings built in place; package renamed to 'lwk')"

# Inject SideSwap Taxi (payjoin) support (build_payjoin_tx). Idempotent; re-applied on every checkout
# because rust_modules/ is wiped above.
sh "$SCRIPT_DIR/payjoin/apply-payjoin.sh"

# Inject async (off-JS-thread) wrappers. Must run AFTER apply-payjoin.sh — build_taxi_tx_async
# calls the payjoin module.
sh "$SCRIPT_DIR/asyncs/apply-asyncs.sh"

# Inject the chip sweep builder (Wollet.build_chip_sweep_tx_async). Must run AFTER apply-asyncs.sh:
# it reuses asyncs.rs's join_err and the uniffi "tokio" feature that script enables.
sh "$SCRIPT_DIR/chipsweep/apply-chipsweep.sh"

# Distrust the compromised eMudhra emSign CAs: webpki-roots 1.0.11 drops their roots and
# rustls-webpki 0.103.16 rejects their leaked intermediates on every rustls connection, Electrum's
# included.
cargo update --manifest-path lwk/Cargo.toml -p webpki-roots@1 -p rustls-webpki
