#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
version="$(node -p 'require("./package.json").version')"
app_name="Conclave Studio Electron"
output="$(mkdir -p "${1:-../dist}" && cd "${1:-../dist}" && pwd)"
staging="$(mktemp -d)"
trap 'rm -rf "$staging"' EXIT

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
cp electron/{main.mjs,window.mjs,backend.mjs,preload.cjs,updater.mjs} "$staging/app/electron/"
node --input-type=module - "$version" > "$staging/app/package.json" <<'JS'
console.log(JSON.stringify({
  name: "conclave-studio-electron",
  productName: "Conclave Studio Electron",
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
  --extend-info="$staging/network.plist" --icon=backend/icons/icon.icns
  --extra-resource="$staging/conclave-studio-electron" --out="$staging/build"
)
if [ -n "${APPLE_SIGNING_IDENTITY:-}" ]; then
  packager_args+=(--osx-sign.identity="$APPLE_SIGNING_IDENTITY")
  touch "$staging/app/electron/signed-update-channel"
fi
if [ -n "${ELECTRON_SIGNING_KEYCHAIN:-}" ]; then
  packager_args+=(--osx-sign.keychain="$ELECTRON_SIGNING_KEYCHAIN")
fi
node_modules/.bin/electron-packager "${packager_args[@]}"
bundle="$staging/build/$app_name-darwin-universal/$app_name.app"
if [ -n "${APPLE_SIGNING_IDENTITY:-}" ]; then
  codesign --verify --deep --strict --verbose=2 "$bundle"
  ditto -c -k --sequesterRsrc --keepParent "$bundle" "$staging/notarize.zip"
  xcrun notarytool submit "$staging/notarize.zip" --apple-id "$APPLE_ID" --password "$APPLE_PASSWORD" --team-id "$APPLE_TEAM_ID" --wait
  xcrun stapler staple "$bundle"
  xcrun stapler validate "$bundle"
  spctl -a -vv "$bundle"
fi
ditto -c -k --sequesterRsrc --keepParent "$bundle" "$output/Conclave-Studio-Electron-$version-universal.zip"
