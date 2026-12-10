#!/usr/bin/env bash
# Tests scripts/install.sh against a local release mirror: standalone (piped)
# install, checksum verification, and install from the plugin directory.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
B="$root/target/release/conclave"
[ -x "$B" ] || cargo build --release --quiet --manifest-path "$root/Cargo.toml"
version="$("$B" --version | awk '{print $2}')"
fail() { echo "FAIL: $*" >&2; exit 1; }

case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) target=x86_64-unknown-linux-musl ;;
  Linux-aarch64|Linux-arm64) target=aarch64-unknown-linux-musl ;;
  Darwin-x86_64) target=x86_64-apple-darwin ;;
  Darwin-arm64) target=aarch64-apple-darwin ;;
  *) echo "skip: unsupported platform"; exit 0 ;;
esac

t="$(mktemp -d)"
port=$((20000 + RANDOM % 20000))
mirror="$t/mirror/v$version"
mkdir -p "$mirror"
tar -czf "$mirror/conclave-$target.tar.gz" -C "$(dirname "$B")" conclave
(cd "$mirror" && { sha256sum conclave-*.tar.gz 2>/dev/null || shasum -a 256 conclave-*.tar.gz; } > SHA256SUMS)
python3 -m http.server "$port" --bind 127.0.0.1 --directory "$t/mirror" >/dev/null 2>&1 &
server=$!
trap 'kill "$server"; rm -rf "$t"' EXIT
for _ in $(seq 50); do curl -fs "http://127.0.0.1:$port/" >/dev/null && break; sleep 0.1; done

export CONCLAVE_RELEASE_URL="http://127.0.0.1:$port" CONCLAVE_VERSION="$version"

# 1. Standalone, as with curl | bash: installs and links into the bin dir.
HOME="$t/h1" CONCLAVE_BIN_DIR="$t/h1/bin" bash < "$root/scripts/install.sh" >/dev/null 2>&1 \
  || fail "standalone install"
"$t/h1/bin/conclave" --version | grep -q "$version" || fail "standalone binary not on bin dir"

# 2. A tampered asset is refused.
echo "0000  conclave-$target.tar.gz" > "$mirror/SHA256SUMS"
HOME="$t/h2" bash < "$root/scripts/install.sh" >/dev/null 2>&1 && fail "bad checksum must be refused"
[ ! -e "$t/h2/.local/share/conclave/bin/conclave" ] || fail "binary installed despite bad checksum"
(cd "$mirror" && { sha256sum conclave-*.tar.gz 2>/dev/null || shasum -a 256 conclave-*.tar.gz; } > SHA256SUMS)

# 3. From the plugin directory: installs into CONCLAVE_HOME, no PATH link.
HOME="$t/h3" bash "$root/scripts/install.sh" >/dev/null 2>&1 || fail "plugin install"
"$t/h3/.local/share/conclave/bin/conclave" --version | grep -q "$version" || fail "plugin binary"
[ ! -e "$t/h3/.local/bin/conclave" ] || fail "plugin install must not touch ~/.local/bin"

echo "install-test: all good"
