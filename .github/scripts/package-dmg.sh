#!/bin/bash
set -euo pipefail

app=$1
version=$2
output=$3
[[ "$version" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]
plist="$app/Contents/Info.plist"
test "$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$plist")" = "$version"
test "$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$plist")" = com.kira.octodeck
test "$(lipo -archs "$app/Contents/MacOS/octodeck")" = arm64
mkdir -p "$output"
image="$output/OctoDeck-$version-macos-arm64.dmg"
staging=$(mktemp -d)
mount=$(mktemp -d)
attached=false
cleanup() {
    if "$attached"; then
        hdiutil detach "$mount"
    fi
    rmdir "$mount"
    rm -rf "$staging"
}
trap cleanup EXIT
ditto "$app" "$staging/OctoDeck.app"
codesign --force --sign - "$staging/OctoDeck.app"
ln -s /Applications "$staging/Applications"
hdiutil create -srcfolder "$staging" -volname OctoDeck -format UDZO "$image"
hdiutil verify "$image"
hdiutil attach -readonly -nobrowse -mountpoint "$mount" "$image"
attached=true
codesign --verify --deep --strict --verbose=2 "$mount/OctoDeck.app"
test "$(readlink "$mount/Applications")" = /Applications
