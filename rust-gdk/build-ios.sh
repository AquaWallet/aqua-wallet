#!/usr/bin/env bash
# Build the patched GDK for iOS devices (arm64) on a macOS host.
#
#   bash rust-gdk/build-ios.sh
#
# Clones GDK_TAG, fails if its gdk.h differs from the one vendored under
# ios/AquaNeo/GdkBridge/include/, applies the patches in this directory (see README.md) and runs
# the build commands of the GDK CI (.osx_env and .ios_release in gitlab/common.yml and
# gitlab/ios.yml of the GDK tree, with --parallel set to the host's cores), plus the Python
# requirements and the iOS Rust target that .ios_release installed up to 0.77.6. Leaves
#   out/ios/libgreen_gdk_full.a
# in the repo root.
#
# Unlike Android there is no builder image: the dependencies (boost, openssl, tor, ...) are
# built from source on the host. Needs Xcode, git, rustup and the Homebrew packages in
# BREW_PACKAGES.

set -euo pipefail

GDK_REPO="https://github.com/Blockstream/gdk.git"
GDK_TAG="release_0.78.1"
# The commit GDK_TAG pointed at when the patches were written; a moved tag fails the build.
GDK_COMMIT="8fcf0f7cb5295e7ded7244697d475f2b21dd9dd2"
# RUST_VERSION of the GDK builder images at GDK_TAG; the GDK iOS CI uses the runner's rustup.
RUST_TOOLCHAIN="1.85.0"
# What the GDK CI passes to `tools/build.sh --install`; the install tree lands under it.
INSTALL_PATH="gdk-iphone"
# bash 4+ and GNU getopt for tools/build.sh, llvm@17 as in .osx_env, the rest for the deps.
BREW_PACKAGES="bash gnu-getopt gnu-sed llvm@17 cmake ninja uv autoconf automake libtool pkg-config"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
# Both builds apply every numbered patch here, in name order, so the platforms cannot diverge.
PATCHES=("$SCRIPT_DIR"/[0-9][0-9][0-9][0-9]-*.patch)
OUT_ROOT="$PROJECT_ROOT/out"
GDK_DIR="$OUT_ROOT/gdk-ios"
DEPS_DIR="$OUT_ROOT/gdk-ios-deps"
OUT_DIR="$OUT_ROOT/ios"
COMMITTED_HEADER="$PROJECT_ROOT/ios/AquaNeo/GdkBridge/include/gdk.h"

if [ "$(uname)" != "Darwin" ]; then
    echo "Error: the iOS GDK builds only on macOS" >&2
    exit 1
fi
for tool in brew git rustup xcodebuild; do
    if ! command -v "$tool" > /dev/null 2>&1; then
        echo "Error: $tool not found" >&2
        exit 1
    fi
done
BREW_PREFIX="$(brew --prefix)"
for package in $BREW_PACKAGES; do
    if [ ! -d "$BREW_PREFIX/opt/$package" ]; then
        echo "Error: Homebrew package $package not installed (brew install $BREW_PACKAGES)" >&2
        exit 1
    fi
done

echo "Building patched GDK $GDK_TAG for iOS (arm64)"
echo "Project root: $PROJECT_ROOT"
echo "Work dir:     $GDK_DIR"
echo "Output:       $OUT_DIR/libgreen_gdk_full.a"

rm -rf "$GDK_DIR" "$DEPS_DIR"
mkdir -p "$OUT_ROOT"
git -c core.autocrlf=false clone --depth 1 --branch "$GDK_TAG" "$GDK_REPO" "$GDK_DIR"
if [ "$(git -C "$GDK_DIR" rev-parse HEAD)" != "$GDK_COMMIT" ]; then
    echo "Error: $GDK_TAG no longer points at $GDK_COMMIT" >&2
    exit 1
fi

echo ""
echo "Checking gdk.h of $GDK_TAG against the vendored one..."
if ! diff -u --strip-trailing-cr "$COMMITTED_HEADER" "$GDK_DIR/include/gdk.h"; then
    cp "$GDK_DIR/include/gdk.h" "$OUT_ROOT/gdk.h"
    echo "Error: gdk.h of $GDK_TAG differs from $COMMITTED_HEADER." >&2
    echo "It is saved as $OUT_ROOT/gdk.h: copy it over the vendored one in the same change" >&2
    echo "that bumps GDK_TAG." >&2
    exit 1
fi

for patch in "${PATCHES[@]}"; do
    echo ""
    echo "Applying $(basename "$patch")..."
    git -C "$GDK_DIR" apply --check "$patch"
    git -C "$GDK_DIR" apply "$patch"
done

echo ""
echo "Running the GDK build..."
LLVM_PATH="$BREW_PREFIX/opt/llvm@17"
JOBS="$(sysctl -n hw.ncpu)"
rustup toolchain install "$RUST_TOOLCHAIN" --profile minimal
rustup target add --toolchain "$RUST_TOOLCHAIN" aarch64-apple-ios
(
    cd "$GDK_DIR"
    export RUSTUP_TOOLCHAIN="$RUST_TOOLCHAIN"
    export PATH="$BREW_PREFIX/opt/gnu-getopt/bin:$BREW_PREFIX/opt/bash/bin:$LLVM_PATH/bin:$PATH"
    export CC="$LLVM_PATH/bin/clang"
    export CXX="$LLVM_PATH/bin/clang++"
    export LDFLAGS="-L$LLVM_PATH/lib"
    export CPPFLAGS="-I$LLVM_PATH/include"
    export CMAKE_PREFIX_PATH="$LLVM_PATH"
    uv venv --python 3.14 venv-3.14
    # shellcheck disable=SC1091
    source venv-3.14/bin/activate
    uv pip install -r ./tools/requirements.txt
    ./tools/builddeps.sh --parallel "$JOBS" --iphone static --prefix "$DEPS_DIR"
    ./tools/build.sh --iphone static --buildtype release --no-deps-rebuild \
        --external-deps-dir "$DEPS_DIR" --parallel "$JOBS" --install "$INSTALL_PATH"
)

echo ""
echo "Collecting the output..."
LIB="$(find "$GDK_DIR/$INSTALL_PATH" -type f -name libgreen_gdk_full.a)"
if [ -z "$LIB" ] || [ "$(printf '%s\n' "$LIB" | wc -l)" -ne 1 ]; then
    echo "Error: expected exactly one libgreen_gdk_full.a under $GDK_DIR/$INSTALL_PATH, found:" >&2
    printf '%s\n' "$LIB" >&2
    exit 1
fi
ARCHS="$(lipo -archs "$LIB")"
if [ "$ARCHS" != "arm64" ]; then
    echo "Error: expected an arm64 device library, $LIB has: $ARCHS" >&2
    exit 1
fi
mkdir -p "$OUT_DIR"
cp "$LIB" "$OUT_DIR/libgreen_gdk_full.a"

echo ""
echo "Build complete!"
lipo -info "$OUT_DIR/libgreen_gdk_full.a"
ls -l "$OUT_DIR/libgreen_gdk_full.a"
