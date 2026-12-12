#!/usr/bin/env bash
# Applies the repository settings an open-source Conclave Studio expects. Run it once, as an
# admin of giolabs/conclave-studio, with the GitHub CLI signed in: `bash scripts/github-settings.sh`.
# It does not change the visibility: make the repository public in Settings first.
set -euo pipefail
repo="giolabs/conclave-studio"

gh api -X PATCH "repos/$repo" \
  -f description="Agentic software engineering with no grey zones: a team of AI agents writes ADRs, specs and code in your repo, and you make the calls. macOS app, Rust CLI and Claude Code plugin." \
  -f homepage="https://github.com/$repo#readme" \
  -F has_issues=true -F has_discussions=true -F has_wiki=false \
  -F allow_squash_merge=true -F allow_merge_commit=false -F allow_rebase_merge=false \
  -f squash_merge_commit_title=PR_TITLE -f squash_merge_commit_message=BLANK \
  -F delete_branch_on_merge=true >/dev/null

gh api -X PUT "repos/$repo/topics" \
  -f 'names[]=adr' -f 'names[]=architecture-decision-records' -f 'names[]=spec-driven-development' \
  -f 'names[]=sdd' -f 'names[]=ai-agents' -f 'names[]=agentic-ai' -f 'names[]=claude-code' \
  -f 'names[]=codex' -f 'names[]=rust' -f 'names[]=tauri' -f 'names[]=macos' \
  -f 'names[]=developer-tools' -f 'names[]=openspec' -f 'names[]=spec-kit' >/dev/null

# main: pull requests only, one approving review from a code owner, CI green and up to date.
gh api -X PUT "repos/$repo/branches/main/protection" --input - >/dev/null <<'JSON'
{
  "required_status_checks": {
    "strict": true,
    "contexts": ["test (ubuntu-latest)", "test (macos-latest)", "studio", "slop"]
  },
  "enforce_admins": false,
  "required_pull_request_reviews": {
    "required_approving_review_count": 1,
    "require_code_owner_reviews": true,
    "dismiss_stale_reviews": true
  },
  "restrictions": null,
  "required_linear_history": true,
  "allow_force_pushes": false,
  "allow_deletions": false,
  "required_conversation_resolution": true
}
JSON

# Vulnerability reports arrive privately (SECURITY.md), with Dependabot alerts and fixes.
gh api -X PUT "repos/$repo/private-vulnerability-reporting" >/dev/null
gh api -X PUT "repos/$repo/vulnerability-alerts" >/dev/null
gh api -X PUT "repos/$repo/automated-security-fixes" >/dev/null

echo "Settings applied to $repo."
