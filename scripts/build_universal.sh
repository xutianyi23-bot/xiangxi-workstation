#!/bin/bash
# Shared native compiler settings for both macOS applications.
set -euo pipefail
cd "$(dirname "$0")/.."
stage=${1:?Expected a build directory}
output=${2:?Expected a destination executable}
shift 2
mkdir -p build/swift-cache
for arch in arm64 x86_64; do
  target="$arch-apple-macos13.0"
  clang -fobjc-arc -target "$target" -fmodules -fmodules-cache-path=build/swift-cache \
    -c macos/PaperProxy.m -o "$stage/PaperProxy-$arch.o"
  swiftc "$@" -target "$target" -O -module-cache-path build/swift-cache \
    -import-objc-header macos/PaperProxy.h "$stage/PaperProxy-$arch.o" -larchive -framework Network \
    macos/*.swift -o "$stage/workspace-$arch"
done
lipo -create "$stage/workspace-arm64" "$stage/workspace-x86_64" -output "$output"
lipo "$output" -verify_arch arm64 x86_64
