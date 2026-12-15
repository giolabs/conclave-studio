#!/usr/bin/env bash
set -euo pipefail

cd "${STUDIO_SOURCE_DIR:-$(dirname "$0")/..}"
version="$(node -p 'require("./package.json").version')"
icon="$PWD/$(node -p 'require("./package.json").config?.macos_icon ?? "backend/icons/icon.icns"')"
test -f "$icon" || { echo "Missing macOS icon: $icon" >&2; exit 1; }
app_name="Conclave Studio"
output="$(mkdir -p "${1:-../dist}" && cd "${1:-../dist}" && pwd)"
staging="$(mktemp -d)"
trap 'rm -rf "$staging"' EXIT

notarize() {
  local artifact="$1" result="$staging/notary-result.json" status=0 submission
  local -a notary_args=(--apple-id "$APPLE_ID" --password "$APPLE_PASSWORD" --team-id "$APPLE_TEAM_ID")
  xcrun notarytool submit "$artifact" "${notary_args[@]}" --wait --output-format json > "$result" || status=$?
  cat "$result"
  if [ "$status" -ne 0 ] || ! jq -e '.status == "Accepted"' "$result" >/dev/null; then
    submission="$(jq -r '.id // empty' "$result" 2>/dev/null || true)"
    if [ -n "$submission" ]; then xcrun notarytool log "$submission" "${notary_args[@]}" || true; fi
    return 1
  fi
}

verify_developer_signature() {
  codesign --verify --deep --strict --verbose=2 "$1"
  codesign --display --verbose=4 "$1" 2>&1 | grep -F "Authority=$APPLE_SIGNING_IDENTITY"
}

npm run build
for arch in aarch64 x86_64; do
  cargo build --locked --release -p conclave-studio --features electron --bin conclave-studio-electron --target "$arch-apple-darwin"
done
target="${CARGO_TARGET_DIR:-../target}"
lipo -create "$target"/{aarch64,x86_64}-apple-darwin/release/conclave-studio-electron -output "$staging/conclave-studio-electron"
chmod 755 "$staging/conclave-studio-electron"

mkdir "$staging/app"
cp -R dist "$staging/app/"
mkdir "$staging/app/electron"
cp electron/{main.mjs,window.mjs,backend.mjs,preload.cjs,updater.mjs,profile.mjs} "$staging/app/electron/"
node --input-type=module - "$version" > "$staging/app/package.json" <<'JS'
console.log(JSON.stringify({
  name: "conclave-studio-electron",
  productName: "Conclave Studio",
  version: process.argv[2],
  main: "electron/main.mjs",
  type: "module",
}));
JS
cat > "$staging/network.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "https://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>NSAppTransportSecurity</key>
  <dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
PLIST

packager_args=(
  "$staging/app" "$app_name" --platform=darwin --arch=universal
  --electron-version="$(node -p 'require("./package.json").devDependencies.electron')"
  --app-bundle-id=uy.com.giolabs.conclave-studio.electron --app-version="$version" --build-version="$version"
  --extend-info="$staging/network.plist" --icon="$icon"
  --extra-resource="$staging/conclave-studio-electron" --out="$staging/build"
)
if [ "${ELECTRON_SIGNED_CHANNEL:-}" = true ]; then
  test -n "${APPLE_SIGNING_IDENTITY:-}"
  touch "$staging/app/electron/signed-update-channel"
fi
node_modules/.bin/electron-packager "${packager_args[@]}"
bundle="$staging/build/$app_name-darwin-universal/$app_name.app"
bundle_icon="$(plutil -extract CFBundleIconFile raw "$bundle/Contents/Info.plist")"
cmp -s "$icon" "$bundle/Contents/Resources/$bundle_icon" || {
  echo "The app bundle does not contain the configured macOS icon." >&2
  exit 1
}
if [ -n "${APPLE_SIGNING_IDENTITY:-}" ]; then
  node --input-type=module - "$bundle" "$(node -p 'require("./package.json").devDependencies.electron')" <<'JS'
import { sign } from "@electron/osx-sign";

await sign({
  app: process.argv[2],
  version: process.argv[3],
  identity: process.env.APPLE_SIGNING_IDENTITY,
  keychain: process.env.ELECTRON_SIGNING_KEYCHAIN,
});
JS
  verify_developer_signature "$bundle"
  ditto -c -k --sequesterRsrc --keepParent "$bundle" "$staging/notarize.zip"
  notarize "$staging/notarize.zip"
  xcrun stapler staple "$bundle"
  xcrun stapler validate "$bundle"
  spctl -a -vv "$bundle"
else
  codesign --force --deep --sign - "$bundle"
fi
codesign --verify --deep --strict --verbose=2 "$bundle"

mkdir "$staging/disk"
ditto "$bundle" "$staging/disk/$app_name.app"
ln -s /Applications "$staging/disk/Applications"
suffix=""
[ -n "${APPLE_SIGNING_IDENTITY:-}" ] || suffix="-unsigned"
dmg="$output/Conclave-Studio-$version-universal$suffix.dmg"
hdiutil create -ov -fs HFS+ -format UDZO -volname "$app_name" -srcfolder "$staging/disk" "$dmg"
if [ -n "${APPLE_SIGNING_IDENTITY:-}" ]; then
  codesign_args=(--force --sign "$APPLE_SIGNING_IDENTITY")
  if [ -n "${ELECTRON_SIGNING_KEYCHAIN:-}" ]; then
    codesign_args+=(--keychain "$ELECTRON_SIGNING_KEYCHAIN")
  fi
  codesign "${codesign_args[@]}" "$dmg"
  verify_developer_signature "$dmg"
  notarize "$dmg"
  xcrun stapler staple "$dmg"
  xcrun stapler validate "$dmg"
  spctl -a -t open --context context:primary-signature -vv "$dmg"
fi
if [ "${ELECTRON_SIGNED_CHANNEL:-}" = true ]; then
  ditto -c -k --sequesterRsrc --keepParent "$bundle" "$output/Conclave-Studio-Electron-$version-universal.zip"
fi
