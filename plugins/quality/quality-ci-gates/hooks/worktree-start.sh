#!/usr/bin/env bash
# SessionStart hook: hands the session's folder to `gate-worktree session-start`, which does
# nothing unless worktree.session_start is true in .claude/quality-ci-gates.json. Then: in a
# session worktree it links what the worktree shares with the main checkout and says when main
# changed the project's working rules since the worktree branched; in the main checkout it sweeps
# landed worktrees. A detached checkout (the push gate's review) is left alone.
# Fails open and loud: without jq or node it prints one line to stderr and stops.
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
input=$(cat)
if ! command -v jq >/dev/null 2>&1; then
  echo "quality-ci-gates/worktree-start: jq was not found, so the worktree was not set up" >&2
  exit 0
fi
if ! command -v node >/dev/null 2>&1; then
  echo "quality-ci-gates/worktree-start: node was not found, so the worktree was not set up" >&2
  exit 0
fi
cwd=$(printf '%s' "$input" | jq -r '.cwd // empty' 2>/dev/null)
[ -n "$cwd" ] && [ -d "$cwd" ] || cwd="${CLAUDE_PROJECT_DIR:-$PWD}"
# Cheap way out for the common case: no settings file, or one that never turns this on.
top=$(git -C "$cwd" rev-parse --show-toplevel 2>/dev/null) || exit 0
grep -q '"session_start"[[:space:]]*:[[:space:]]*true' "$top/.claude/quality-ci-gates.json" 2>/dev/null || exit 0
node "$here/../bin/gate-worktree" session-start --cwd "$cwd" 2>/dev/null
exit 0
