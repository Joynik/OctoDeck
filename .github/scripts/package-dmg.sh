#!/bin/bash
set -euo pipefail

app=$1
version=$2
output=$3
[[ "$version" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]
plist="$app/Contents/Info.plist"
test "$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' "$plist")" = "$version"
test "$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$plist")" = com.kira.toolatlas
test "$(lipo -archs "$app/Contents/MacOS/toolatlas")" = arm64
mkdir -p "$output"
image="$output/ToolAtlas-$version-macos-arm64.dmg"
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
ditto "$app" "$staging/ToolAtlas.app"
codesign --force --sign - "$staging/ToolAtlas.app"
ln -s /Applications "$staging/Applications"
hdiutil create -srcfolder "$staging" -volname ToolAtlas -format UDZO "$image"
hdiutil verify "$image"
hdiutil attach -readonly -nobrowse -mountpoint "$mount" "$image"
attached=true
codesign --verify --deep --strict --verbose=2 "$mount/ToolAtlas.app"
test "$(readlink "$mount/Applications")" = /Applications
