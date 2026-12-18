#!/bin/bash
# Build boltz-uniffi for Android

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
OUTPUT_DIR="$PROJECT_ROOT/android/app/src/main"

echo "Building boltz-uniffi for Android..."
echo "Project root: $PROJECT_ROOT"
echo "Output dir: $OUTPUT_DIR"

# Check for required tools
if ! command -v cargo &> /dev/null; then
    echo "Error: cargo not found. Please install Rust."
    exit 1
fi

# Add Android targets if not present
echo "Adding Android targets..."
rustup target add aarch64-linux-android
rustup target add armv7-linux-androideabi
rustup target add i686-linux-android
rustup target add x86_64-linux-android

# Find Android NDK
if [ -z "$ANDROID_NDK_HOME" ]; then
    # Try common locations
    if [ -d "$HOME/Library/Android/sdk/ndk" ]; then
        ANDROID_NDK_HOME=$(ls -d $HOME/Library/Android/sdk/ndk/*/ 2>/dev/null | tail -1 | sed 's/\/$//')
    elif [ -d "$ANDROID_HOME/ndk" ]; then
        ANDROID_NDK_HOME=$(ls -d $ANDROID_HOME/ndk/*/ 2>/dev/null | tail -1 | sed 's/\/$//')
    fi
fi

if [ -z "$ANDROID_NDK_HOME" ]; then
    echo "Error: ANDROID_NDK_HOME not set. Please set it to your NDK path."
    exit 1
fi

echo "Using NDK: $ANDROID_NDK_HOME"

# Detect host OS
HOST_OS=$(uname -s | tr '[:upper:]' '[:lower:]')
if [ "$HOST_OS" = "darwin" ]; then
    HOST_ARCH="darwin-x86_64"
    HOST_LIB_EXT="dylib"
elif [ "$HOST_OS" = "linux" ]; then
    HOST_ARCH="linux-x86_64"
    HOST_LIB_EXT="so"
else
    echo "Error: Unsupported host OS: $HOST_OS"
    exit 1
fi

# Setup cargo config for cross-compilation
mkdir -p "$SCRIPT_DIR/.cargo"
cat > "$SCRIPT_DIR/.cargo/config.toml" << EOF
[target.aarch64-linux-android]
linker = "$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/$HOST_ARCH/bin/aarch64-linux-android24-clang"

[target.armv7-linux-androideabi]
linker = "$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/$HOST_ARCH/bin/armv7a-linux-androideabi24-clang"

[target.i686-linux-android]
linker = "$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/$HOST_ARCH/bin/i686-linux-android24-clang"

[target.x86_64-linux-android]
linker = "$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/$HOST_ARCH/bin/x86_64-linux-android24-clang"

[env]
OPENSSL_STATIC = "1"
OPENSSL_NO_VENDOR = "0"
EOF

cd "$SCRIPT_DIR"

# First, build for the host to generate the library needed for uniffi-bindgen
echo ""
echo "Building for host ($HOST_OS, needed for binding generation)..."
cargo build --release

# Verify the host library was created (.dylib on macOS, .so on Linux)
if [ ! -f "$SCRIPT_DIR/target/release/libboltz_uniffi.$HOST_LIB_EXT" ]; then
    echo "Error: Failed to build host library (libboltz_uniffi.$HOST_LIB_EXT)"
    exit 1
fi

# Get the toolchain bin directory
TOOLCHAIN_BIN="$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/$HOST_ARCH/bin"

# Add toolchain to PATH so OpenSSL can find ranlib, etc.
export PATH="$TOOLCHAIN_BIN:$PATH"

# Create symlinks for tools that OpenSSL expects with target prefix
# OpenSSL looks for aarch64-linux-android-ranlib etc.
create_tool_symlinks() {
    local TARGET=$1
    local CLANG_PREFIX=$2

    # Create symlinks only if they don't exist
    for tool in ar ranlib nm strip; do
        local LINK_NAME="$TOOLCHAIN_BIN/${TARGET}-${tool}"
        if [ ! -e "$LINK_NAME" ]; then
            ln -sf "$TOOLCHAIN_BIN/llvm-${tool}" "$LINK_NAME" 2>/dev/null || true
        fi
    done
}

create_tool_symlinks "aarch64-linux-android" "aarch64-linux-android24"
create_tool_symlinks "armv7a-linux-androideabi" "armv7a-linux-androideabi24"
create_tool_symlinks "i686-linux-android" "i686-linux-android24"
create_tool_symlinks "x86_64-linux-android" "x86_64-linux-android24"

# Build for each architecture
echo ""
echo "Building for arm64-v8a..."
export CC_aarch64_linux_android="$TOOLCHAIN_BIN/aarch64-linux-android24-clang"
export CXX_aarch64_linux_android="$TOOLCHAIN_BIN/aarch64-linux-android24-clang++"
export AR_aarch64_linux_android="$TOOLCHAIN_BIN/llvm-ar"
export RANLIB_aarch64_linux_android="$TOOLCHAIN_BIN/llvm-ranlib"
cargo build --release --target aarch64-linux-android -j 2

echo ""
echo "Building for armeabi-v7a..."
export CC_armv7_linux_androideabi="$TOOLCHAIN_BIN/armv7a-linux-androideabi24-clang"
export CXX_armv7_linux_androideabi="$TOOLCHAIN_BIN/armv7a-linux-androideabi24-clang++"
export AR_armv7_linux_androideabi="$TOOLCHAIN_BIN/llvm-ar"
export RANLIB_armv7_linux_androideabi="$TOOLCHAIN_BIN/llvm-ranlib"
cargo build --release --target armv7-linux-androideabi -j 2

echo ""
echo "Building for x86..."
export CC_i686_linux_android="$TOOLCHAIN_BIN/i686-linux-android24-clang"
export CXX_i686_linux_android="$TOOLCHAIN_BIN/i686-linux-android24-clang++"
export AR_i686_linux_android="$TOOLCHAIN_BIN/llvm-ar"
export RANLIB_i686_linux_android="$TOOLCHAIN_BIN/llvm-ranlib"
cargo build --release --target i686-linux-android -j 2

echo ""
echo "Building for x86_64..."
export CC_x86_64_linux_android="$TOOLCHAIN_BIN/x86_64-linux-android24-clang"
export CXX_x86_64_linux_android="$TOOLCHAIN_BIN/x86_64-linux-android24-clang++"
export AR_x86_64_linux_android="$TOOLCHAIN_BIN/llvm-ar"
export RANLIB_x86_64_linux_android="$TOOLCHAIN_BIN/llvm-ranlib"
cargo build --release --target x86_64-linux-android -j 2

# Copy libraries to jniLibs
echo ""
echo "Copying libraries to Android project..."
mkdir -p "$OUTPUT_DIR/jniLibs/arm64-v8a"
mkdir -p "$OUTPUT_DIR/jniLibs/armeabi-v7a"
mkdir -p "$OUTPUT_DIR/jniLibs/x86"
mkdir -p "$OUTPUT_DIR/jniLibs/x86_64"

cp "$SCRIPT_DIR/target/aarch64-linux-android/release/libboltz_uniffi.so" "$OUTPUT_DIR/jniLibs/arm64-v8a/"
cp "$SCRIPT_DIR/target/armv7-linux-androideabi/release/libboltz_uniffi.so" "$OUTPUT_DIR/jniLibs/armeabi-v7a/"
cp "$SCRIPT_DIR/target/i686-linux-android/release/libboltz_uniffi.so" "$OUTPUT_DIR/jniLibs/x86/"
cp "$SCRIPT_DIR/target/x86_64-linux-android/release/libboltz_uniffi.so" "$OUTPUT_DIR/jniLibs/x86_64/"

# Generate Kotlin bindings. uniffi-bindgen writes the file under the package path
# (uniffi/boltz_uniffi/boltz_uniffi.kt) inside --out-dir, so the out-dir is the java root.
echo ""
echo "Generating Kotlin bindings..."
BINDINGS_DIR="$OUTPUT_DIR/java"
mkdir -p "$BINDINGS_DIR"

# Use the already built library to generate bindings
cargo run --release --bin uniffi-bindgen -- generate \
    --library --metadata-no-deps \
    "$SCRIPT_DIR/target/release/libboltz_uniffi.$HOST_LIB_EXT" \
    --language kotlin \
    --out-dir "$BINDINGS_DIR"

echo ""
echo "Build complete!"
echo "Libraries copied to: $OUTPUT_DIR/jniLibs/"
echo "Kotlin bindings generated in: $BINDINGS_DIR/uniffi/boltz_uniffi"
