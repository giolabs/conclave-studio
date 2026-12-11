#!/usr/bin/env bash
# Installs the conclave binary into ${CONCLAVE_HOME:-~/.local/share/conclave}/bin.
#
# Works in two modes:
# - From a checkout or the installed Claude Code plugin: installs the version in
#   .claude-plugin/plugin.json.
# - Standalone (curl -fsSL .../install.sh | bash): installs the latest release
#   and links it into ${CONCLAVE_BIN_DIR:-~/.local/bin} so it is on PATH.
#
# 1) Downloads the release asset for this OS/arch from GitHub Releases and
#    checks it against the release's SHA256SUMS.
# 2) If there is no release for this system, builds from source with cargo.
#
# Environment: CONCLAVE_VERSION (e.g. 0.1.0), CONCLAVE_HOME, CONCLAVE_BIN_DIR,
# CONCLAVE_REPO (owner/name), CONCLAVE_RELEASE_URL (mirror of .../releases/download).
set -euo pipefail

repo="${CONCLAVE_REPO:-giolabs/conclave-studio}"
dest="${CONCLAVE_HOME:-$HOME/.local/share/conclave}/bin"

die() { echo "conclave: $*" >&2; exit 1; }

# Repo root when the script runs from a checkout or the plugin; empty when piped.
find_root() {
  local src="${BASH_SOURCE[0]:-}"
  [ -n "$src" ] && [ -f "$src" ] || return 0
  local root
  root="$(cd "$(dirname "$src")/.." && pwd)"
  [ -f "$root/.claude-plugin/plugin.json" ] && echo "$root"
  return 0
}

detect_target() {
  case "$(uname -s)-$(uname -m)" in
    Linux-x86_64) echo x86_64-unknown-linux-musl ;;
    Linux-aarch64|Linux-arm64) echo aarch64-unknown-linux-musl ;;
    Darwin-x86_64) echo x86_64-apple-darwin ;;
    Darwin-arm64) echo aarch64-apple-darwin ;;
    *) echo "" ;;
  esac
}

# The tag of the latest release, read from the redirect of /releases/latest.
latest_version() {
  local url
  url="$(curl -fsSLI -o /dev/null -w '%{url_effective}' "https://github.com/$repo/releases/latest")" \
    || die "could not find the latest release of $repo (none published yet, the repo is private, or GitHub is unreachable); set CONCLAVE_VERSION or install with cargo"
  case "$url" in
    */releases/tag/v*) echo "${url##*/releases/tag/v}" ;;
    *) die "no release published yet in $repo; set CONCLAVE_VERSION or install with cargo" ;;
  esac
}

resolve_version() {
  local root="$1"
  if [ -n "${CONCLAVE_VERSION:-}" ]; then echo "${CONCLAVE_VERSION#v}"; return; fi
  if [ -n "$root" ]; then
    sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$root/.claude-plugin/plugin.json" | head -1
    return
  fi
  latest_version
}

sha256_of() {
  if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1
  else shasum -a 256 "$1" | cut -d' ' -f1; fi
}

# Downloads and verifies the release asset. Returns 1 if there is no asset.
download_release() {
  local version="$1" target="$2" tmp="$3"
  local base="${CONCLAVE_RELEASE_URL:-https://github.com/$repo/releases/download}/v$version"
  local asset="conclave-$target.tar.gz"
  curl -fsSL "$base/$asset" -o "$tmp/$asset" || return 1
  curl -fsSL "$base/SHA256SUMS" -o "$tmp/SHA256SUMS" || die "release v$version has no SHA256SUMS"
  local want got
  want="$(awk -v f="$asset" '$2 == f {print $1}' "$tmp/SHA256SUMS")"
  got="$(sha256_of "$tmp/$asset")"
  [ -n "$want" ] && [ "$want" = "$got" ] || die "checksum mismatch for $asset"
  tar -xzf "$tmp/$asset" -C "$tmp"
  [ -f "$tmp/conclave" ] || die "$asset does not contain the conclave binary"
  install -m 755 "$tmp/conclave" "$dest/conclave"
}

build_from_source() {
  local version="$1" root="$2"
  command -v cargo >/dev/null \
    || die "no release for this system and no cargo. Install Rust from https://rustup.rs and run this again"
  echo "conclave: no v$version release for this system; building from source…" >&2
  if [ -n "$root" ] && [ -f "$root/Cargo.toml" ]; then
    cargo build --release --quiet --manifest-path "$root/Cargo.toml"
    install -m 755 "$root/target/release/conclave" "$dest/conclave"
  else
    local tmp
    tmp="$(mktemp -d)"
    cargo install --quiet --locked --git "https://github.com/$repo" --tag "v$version" --root "$tmp"
    install -m 755 "$tmp/bin/conclave" "$dest/conclave"
    rm -rf "$tmp"
  fi
}

# Standalone installs also get a link on PATH.
link_on_path() {
  local bindir="${CONCLAVE_BIN_DIR:-$HOME/.local/bin}"
  mkdir -p "$bindir"
  ln -sf "$dest/conclave" "$bindir/conclave"
  case ":$PATH:" in
    *":$bindir:"*) ;;
    *) echo "conclave: add $bindir to your PATH, e.g. echo 'export PATH=\"$bindir:\$PATH\"' >> ~/.bashrc" >&2 ;;
  esac
}

main() {
  command -v curl >/dev/null || die "curl is required"
  local root version target
  root="$(find_root)"
  version="$(resolve_version "$root")"
  target="$(detect_target)"
  mkdir -p "$dest"
  tmp="$(mktemp -d)" # global: the EXIT trap runs after main returns
  trap 'rm -rf "$tmp"' EXIT
  if [ -n "$target" ] && download_release "$version" "$target" "$tmp"; then
    echo "conclave $version installed to $dest"
  else
    build_from_source "$version" "$root"
    echo "conclave $version built and installed to $dest"
  fi
  [ -n "$root" ] || link_on_path
}

main "$@"
