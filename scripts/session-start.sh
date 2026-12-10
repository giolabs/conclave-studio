#!/usr/bin/env bash
# SessionStart: make sure the binary exists, refresh the local memory, and give
# Claude a one-line summary. Never fails the session.
root="${CLAUDE_PLUGIN_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
bin="$root/bin/conclave"
if ! "$bin" --version >/dev/null 2>&1; then
  bash "$root/scripts/install.sh" >/dev/null 2>&1 || { echo "conclave: binario no instalado; corré bash \"$root/scripts/install.sh\""; exit 0; }
fi
cd "${CLAUDE_PROJECT_DIR:-$PWD}" 2>/dev/null || exit 0
[ -f .conclave/config.toml ] || exit 0
"$bin" status --brief 2>/dev/null || true
exit 0
