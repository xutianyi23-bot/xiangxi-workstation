#!/bin/bash
# Run from any directory. Synthetic workspaces live in temporary folders only.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build
stage=$(mktemp -d build/test.XXXXXX)
trap 'rm -rf "$stage"' EXIT
export PYTHONDONTWRITEBYTECODE=1

for file in web/*.js paper-station/web/*.js; do node --check "$file"; done
if [ -f windows/bridge.js ]; then node --check windows/bridge.js; fi
node --test --test-reporter=spec tests/*.cjs

if [ -f scripts/test_windows.py ]; then
  if command -v mcs >/dev/null && command -v mono >/dev/null; then
    python3 scripts/test_windows.py
  else
    printf '%s\n' '未运行可选的 Windows 测试。可在 Windows 上运行 python scripts/test_windows.py。'
  fi
fi
if [ "$(uname -s)" != Darwin ]; then
  printf '%s\n' '当前系统无法运行 macOS 原生与 WebKit 测试。'
  exit 0
fi

mkdir -p build/swift-cache
target="${TEST_ARCH:-$(uname -m)}-apple-macos13.0"
clang -target "$target" -fobjc-arc -fmodules -fmodules-cache-path=build/swift-cache -c macos/PaperProxy.m -o "$stage/proxy.o"
swift=(swiftc -target "$target" -module-cache-path build/swift-cache)
bridge=(-import-objc-header macos/PaperProxy.h "$stage/proxy.o" -larchive)
"${swift[@]}" macos/ModelService.swift tests/ModelProtocols.swift -o "$stage/models"
"$stage/models"
"${swift[@]}" "${bridge[@]}" macos/ModelService.swift macos/WordPackage.swift tests/WordPackageRoundTrip.swift -o "$stage/word"
"$stage/word"
args=(-D WORKSPACE_TESTS "${bridge[@]}" -framework Network macos/*.swift tests/WebKitSmoke.swift)
"${swift[@]}" "${args[@]}" -o "$stage/main-test"
"${swift[@]}" -D PAPER_STATION "${args[@]}" tests/NativeWorkflow.swift -o "$stage/paper-test"
"$stage/paper-test"
bash scripts/stage_paper_web.sh "$stage/paper-web"
node --check "$stage/paper-web/interface-catalogue.js"
for scenario in workstation library large-workspace; do
  "$stage/main-test" web/index.html "tests/$scenario-smoke.js"
done
"$stage/paper-test" "$stage/paper-web/index.html" tests/station-smoke.js
"$stage/paper-test" "$stage/paper-web/index.html" tests/station-word-smoke.js
"$stage/paper-test" "$stage/paper-web/index.html" tests/station-anchors-smoke.js
TEST_JOURNAL=1 "$stage/paper-test" "$stage/paper-web/index.html" tests/station-generation-smoke.js
TEST_SAVE_FAILURE=1 "$stage/main-test" web/index.html tests/retry-smoke.js
TEST_SAVE_FAILURE=1 "$stage/paper-test" "$stage/paper-web/index.html" tests/retry-smoke.js
for width in 890 1440; do
  TEST_WIDTH=$width "$stage/main-test" web/index.html tests/layout-smoke.js
  TEST_WIDTH=$width "$stage/paper-test" "$stage/paper-web/index.html" tests/layout-smoke.js
done
