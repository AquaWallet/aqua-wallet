#!/bin/sh
# Inject the chip sweep builder (chipsweep.rs) into the fetched lwk_bindings crate. Idempotent;
# fetch-lwk.sh runs it after apply-asyncs.sh.
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
BINDINGS_DIR="$SCRIPT_DIR/../rust_modules/lwk/lwk_bindings"
LIB_RS="$BINDINGS_DIR/src/lib.rs"
CARGO_TOML="$BINDINGS_DIR/Cargo.toml"

if [ ! -d "$BINDINGS_DIR" ]; then
  echo "✗ apply-chipsweep: $BINDINGS_DIR not found, run fetch-lwk.sh first." >&2
  exit 1
fi

# chipsweep.rs calls asyncs.rs's join_err and exports a tokio async method.
if [ ! -f "$BINDINGS_DIR/src/asyncs.rs" ]; then
  echo "✗ apply-chipsweep: asyncs module missing, apply-asyncs.sh must run first." >&2
  exit 1
fi
if ! grep -q '^uniffi = .*"tokio"' "$CARGO_TOML"; then
  echo "✗ apply-chipsweep: the uniffi dependency lacks the \"tokio\" feature, apply-asyncs.sh must run first." >&2
  exit 1
fi

cp "$SCRIPT_DIR/chipsweep.rs" "$BINDINGS_DIR/src/chipsweep.rs"

if ! grep -q '^mod chipsweep;' "$LIB_RS"; then
  printf '\n// Chip sweep builder, injected by chipsweep/apply-chipsweep.sh\nmod chipsweep;\n' >> "$LIB_RS"
fi

echo "✓ apply-chipsweep: injected chipsweep.rs + mod into lwk_bindings"
