#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' macos/Info.plist)
mkdir -p "build/$version" build/swift-cache
stage=$(mktemp -d "build/$version/.package.XXXXXX")
trap 'rm -rf "$stage"' EXIT
out="$stage/相析.app"
archive="相析-$version-内测版-macOS.zip"
mkdir -p "$out/Contents/MacOS" "$out/Contents/Resources/web"
bash scripts/build_universal.sh "$stage" "$out/Contents/MacOS/ChemistWorkspace"
cp macos/Info.plist "$out/Contents/"
sed "s|</head>|<meta name=\"application-version\" content=\"$version\"></head>|" web/index.html > "$out/Contents/Resources/web/index.html"
cp web/*.js web/style.css web/xiangxi.svg "$out/Contents/Resources/web/"
cp LICENSE.md macos/WordRevision.schema.json macos/mail_reader.py macos/reagent_heic.py macos/template_deck.py macos/ReportBase.pptx macos/Workspace.icns "$out/Contents/Resources/"
codesign --force --sign - "$out"
codesign --verify --strict "$out"
ditto -c -k --norsrc --noextattr --keepParent "$out" "$stage/$archive"
unzip -tq "$stage/$archive"
if [ -d "build/$version/相析.app" ]; then
  if /usr/sbin/lsof -t "build/$version/相析.app/Contents/MacOS/ChemistWorkspace" >/dev/null 2>&1; then
    printf '相析正在使用此构建目录，请退出该版本或构建到新的版本目录。\n' >&2
    exit 1
  fi
  mv "build/$version/相析.app" "$stage/previous.app"
fi
mv "$out" "build/$version/相析.app"
mv "$stage/$archive" "build/$archive"
