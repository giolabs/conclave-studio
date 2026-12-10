#!/usr/bin/env bash
# SessionStart: make sure the binary exists, refresh the local memory, and give
# Claude a one-line summary. Never fails the session.
root="${CLAUDE_PLUGIN_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
bin="$root/bin/conclave"
# Install on first run, and again after a plugin update changes the version.
want="$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$root/.claude-plugin/plugin.json" | head -1)"
have="$("$bin" --version 2>/dev/null | awk '{print $2}')"
if [ "$have" != "$want" ]; then
  bash "$root/scripts/install.sh" >/dev/null 2>&1 || {
    [ -n "$have" ] || { echo "conclave: binary not installed; run bash \"$root/scripts/install.sh\""; exit 0; }
    echo "conclave: running $have; could not update to $want (run bash \"$root/scripts/install.sh\")"
  }
fi
cd "${CLAUDE_PROJECT_DIR:-$PWD}" 2>/dev/null || exit 0
[ -f .conclave/config.toml ] || exit 0
"$bin" status --brief 2>/dev/null || true
exit 0
