#!/bin/sh
# Inject SideSwap Taxi (payjoin) support into the freshly-fetched lwk_bindings crate.
#
# `fetch-lwk.sh` does `rm -rf rust_modules` and re-clones Blockstream/lwk every run, so any edit
# inside rust_modules/ is wiped. This script re-applies our payjoin additions after each checkout;
# fetch-lwk.sh calls it as its final step. It is idempotent — safe to run repeatedly.
#
# It (1) copies wollet_payjoin.rs into the crate, (2) declares `mod wollet_payjoin;` in lib.rs, and
# (3) merges the sideswap + anyhow deps (Cargo.additions.toml) under [dependencies].
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
BINDINGS_DIR="$SCRIPT_DIR/../rust_modules/lwk/lwk_bindings"
LIB_RS="$BINDINGS_DIR/src/lib.rs"
CARGO_TOML="$BINDINGS_DIR/Cargo.toml"
ADDITIONS="$SCRIPT_DIR/Cargo.additions.toml"
MODULE_SRC="$SCRIPT_DIR/wollet_payjoin.rs"
MODULE_DST="$BINDINGS_DIR/src/wollet_payjoin.rs"

if [ ! -d "$BINDINGS_DIR" ]; then
  echo "✗ apply-payjoin: $BINDINGS_DIR not found — run fetch-lwk.sh (pnpm ubrn:checkout) first." >&2
  exit 1
fi

# 1. Copy the payjoin module into the crate (overwrite → always the latest source).
cp "$MODULE_SRC" "$MODULE_DST"

# 2. Declare the module in lib.rs (idempotent).
if ! grep -q '^mod wollet_payjoin;' "$LIB_RS"; then
  printf '\n// SideSwap Taxi (payjoin) — injected by payjoin/apply-payjoin.sh\nmod wollet_payjoin;\n' >> "$LIB_RS"
fi

# 3. Merge the extra deps (sideswap, anyhow) under [dependencies] (idempotent).
#    Grabs every `name = ...` line from Cargo.additions.toml, skipping comments/blanks.
if ! grep -q '^sideswap_payjoin' "$CARGO_TOML"; then
  awk '
    FNR==NR {
      if ($0 ~ /^[A-Za-z0-9_-]+[[:space:]]*=/) deps[n++]=$0
      next
    }
    { print }
    /^\[dependencies\]/ && !done {
      for (i = 0; i < n; i++) print deps[i]
      done = 1
    }
  ' "$ADDITIONS" "$CARGO_TOML" > "$CARGO_TOML.tmp" && mv "$CARGO_TOML.tmp" "$CARGO_TOML"
fi

echo "✓ apply-payjoin: injected wollet_payjoin.rs + mod + sideswap deps into lwk_bindings"
