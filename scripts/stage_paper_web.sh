#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
web=${1:?Expected a staging directory for the paper workstation}
version=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' paper-station/Info.plist)
mkdir -p "$web"
cp paper-station/web/* "$web/"
sed "s|</head>|<meta name=\"application-version\" content=\"$version\"></head>|" paper-station/web/index.html > "$web/index.html"
for asset in persistence tabular providers access literature-batch background context-budget citations journal-picker manuscript-import manuscript word-workspace meeting-notes paper-revisions provider-page provider-session cnki-login-status interface; do
  cp "web/$asset.js" "$web/"
done
# Reuse the shared translations for labels found in the paper workstation's shipped sources.
{
  printf "'use strict';\nconst interfaceCatalogue = [\n"
  awk -F '"' -v catalogue=web/interface-catalogue.js '
    FILENAME != catalogue { source = source $0 "\n"; next }
    /^\["/ && index(source, $2) { sub(/,$/, ""); print $0 "," }
  ' "$web/"*.js macos/{InterfaceLanguage,PaperStation,StationDataImport}.swift web/interface-catalogue.js
  sed '1d;$d' paper-station/interface-rows.json
  printf '];\n'
} > "$web/interface-catalogue.tmp"
mv "$web/interface-catalogue.tmp" "$web/interface-catalogue.js"
cp web/xiangxi.svg web/style.css "$web/"
