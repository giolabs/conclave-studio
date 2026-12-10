#!/usr/bin/env bash
# Installs the conclave binary into ${CONCLAVE_HOME:-~/.local/share/conclave}/bin.
# 1) Downloads the release asset for this OS/arch from GitHub Releases.
# 2) If there is no release yet, builds from source with cargo.
set -euo pipefail
repo="${CONCLAVE_REPO:-giolabs/conclave-sdd}"
dest="${CONCLAVE_HOME:-$HOME/.local/share/conclave}/bin"
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
version="$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$root/.claude-plugin/plugin.json" | head -1)"
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) target=x86_64-unknown-linux-gnu ;;
  Linux-aarch64|Linux-arm64) target=aarch64-unknown-linux-gnu ;;
  Darwin-x86_64) target=x86_64-apple-darwin ;;
  Darwin-arm64) target=aarch64-apple-darwin ;;
  *) target="" ;;
esac
mkdir -p "$dest"
if [ -n "$target" ] && command -v curl >/dev/null; then
  url="https://github.com/$repo/releases/download/v$version/conclave-$target.tar.gz"
  tmp="$(mktemp -d)"
  if curl -fsSL "$url" -o "$tmp/c.tgz" 2>/dev/null && tar -xzf "$tmp/c.tgz" -C "$tmp" && [ -f "$tmp/conclave" ]; then
    install -m 755 "$tmp/conclave" "$dest/conclave"
    rm -rf "$tmp"
    echo "conclave $version instalado en $dest"
    exit 0
  fi
  rm -rf "$tmp"
fi
if command -v cargo >/dev/null; then
  echo "conclave: no hay release v$version para $target; compilando desde el código…" >&2
  cargo build --release --quiet --manifest-path "$root/Cargo.toml"
  install -m 755 "$root/target/release/conclave" "$dest/conclave"
  echo "conclave compilado e instalado en $dest"
  exit 0
fi
echo "conclave: no pude instalar (sin release para este sistema y sin cargo). Instalá Rust: https://rustup.rs" >&2
exit 1
