#!/bin/bash
# Build boltz-uniffi for iOS

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
OUTPUT_DIR="$PROJECT_ROOT/ios/AquaNeo"

# Set iOS deployment target to ensure consistent builds
export IPHONEOS_DEPLOYMENT_TARGET=14.0

echo "Building boltz-uniffi for iOS..."
echo "Project root: $PROJECT_ROOT"
echo "Output dir: $OUTPUT_DIR"

# Check for required tools
if ! command -v cargo &> /dev/null; then
    echo "Error: cargo not found. Please install Rust."
    exit 1
fi

if ! command -v xcodebuild &> /dev/null; then
    echo "Error: xcodebuild not found. Please install Xcode."
    exit 1
fi

# Add iOS targets if not present
echo "Adding iOS targets..."
rustup target add aarch64-apple-ios
rustup target add aarch64-apple-ios-sim
rustup target add x86_64-apple-ios

cd "$SCRIPT_DIR"

# First, build for macOS to generate the library needed for uniffi-bindgen
echo ""
echo "Building for macOS (needed for binding generation)..."
cargo build --release

# Verify the dylib was created
if [ ! -f "$SCRIPT_DIR/target/release/libboltz_uniffi.dylib" ]; then
    echo "Error: Failed to build macOS library"
    exit 1
fi

# Build for iOS device (arm64)
echo ""
echo "Building for iOS device (arm64)..."
cargo build --release --target aarch64-apple-ios

# Build for iOS simulator (arm64 - M1/M2 Macs)
echo ""
echo "Building for iOS simulator (arm64)..."
cargo build --release --target aarch64-apple-ios-sim

# Build for iOS simulator (x86_64 - Intel Macs)
echo ""
echo "Building for iOS simulator (x86_64)..."
cargo build --release --target x86_64-apple-ios

# Create output directories
FRAMEWORK_DIR="$OUTPUT_DIR/Frameworks"
BINDINGS_DIR="$OUTPUT_DIR/BoltzUniffi"
mkdir -p "$FRAMEWORK_DIR"
mkdir -p "$BINDINGS_DIR"

# Create universal simulator library
echo ""
echo "Creating universal simulator library..."
mkdir -p "$SCRIPT_DIR/target/ios-simulator-universal/release"
lipo -create \
    "$SCRIPT_DIR/target/aarch64-apple-ios-sim/release/libboltz_uniffi.a" \
    "$SCRIPT_DIR/target/x86_64-apple-ios/release/libboltz_uniffi.a" \
    -output "$SCRIPT_DIR/target/ios-simulator-universal/release/libboltz_uniffi.a"

# Create XCFramework
echo ""
echo "Creating XCFramework..."
XCFRAMEWORK_PATH="$FRAMEWORK_DIR/BoltzUniffi.xcframework"
rm -rf "$XCFRAMEWORK_PATH"

xcodebuild -create-xcframework \
    -library "$SCRIPT_DIR/target/aarch64-apple-ios/release/libboltz_uniffi.a" \
    -library "$SCRIPT_DIR/target/ios-simulator-universal/release/libboltz_uniffi.a" \
    -output "$XCFRAMEWORK_PATH"

echo "XCFramework created at: $XCFRAMEWORK_PATH"

# Generate Swift bindings
echo ""
echo "Generating Swift bindings..."
cargo run --release --bin uniffi-bindgen -- generate \
    --library --metadata-no-deps \
    "$SCRIPT_DIR/target/release/libboltz_uniffi.dylib" \
    --language swift \
    --out-dir "$BINDINGS_DIR"

# The generated files are:
# - boltz_uniffi.swift (main bindings)
# - boltz_uniffiFFI.h (C header)
# - boltz_uniffiFFI.modulemap (module map)

echo ""
echo "Build complete!"
echo "XCFramework: $XCFRAMEWORK_PATH"
echo "Swift bindings: $BINDINGS_DIR"
echo ""
echo "Next steps:"
echo "1. Add BoltzUniffi.xcframework to your Xcode project"
echo "2. Add the Swift bindings to your project"
echo "3. Add the bridging header imports"
