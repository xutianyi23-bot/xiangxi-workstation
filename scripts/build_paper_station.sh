#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."

version=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' paper-station/Info.plist)
destination="build/paper-station/$version"
mkdir -p "$destination" build/swift-cache
stage=$(mktemp -d "$destination/.package.XXXXXX")
trap 'rm -rf "$stage"' EXIT
name="相析-论文工作站.app"
archive="相析-论文工作站-$version-macOS.zip"
app="$stage/$name"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources/web"

bash scripts/build_universal.sh "$stage" "$app/Contents/MacOS/PaperStation" -D PAPER_STATION
cp paper-station/Info.plist "$app/Contents/"
bash scripts/stage_paper_web.sh "$app/Contents/Resources/web"
cp LICENSE.md macos/Workspace.icns macos/WordRevision.schema.json "$app/Contents/Resources/"

codesign --force --sign - "$app"
codesign --verify --strict "$app"
ditto -c -k --norsrc --noextattr --keepParent "$app" "$stage/$archive"
unzip -tq "$stage/$archive"
if [ -d "$destination/$name" ]; then
  if /usr/sbin/lsof -t "$destination/$name/Contents/MacOS/PaperStation" >/dev/null 2>&1; then
    printf '请先退出正在运行的 %s，或构建到新的版本目录。\n' "$name" >&2
    exit 1
  fi
  mv "$destination/$name" "$stage/previous.app"
fi
mv "$app" "$destination/$name"
mv "$stage/$archive" "$destination/$archive"
