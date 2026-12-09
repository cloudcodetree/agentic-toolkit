#!/usr/bin/env bash
# SessionStart launcher for session-brief.py. Off by default.
#
# With no .claude/project-knowledge-base.json in the project it exits at once, so a project that never
# turned the brief on pays nothing. Fails open and loud: with no python3 it says so in one line and exits 0.
# Uses no external commands, so it works on a bare PATH.

root="${CLAUDE_PROJECT_DIR:-$PWD}"
if [ ! -f "$root/.claude/project-knowledge-base.json" ]; then
  exit 0
fi

case "$0" in
  */*) here="${0%/*}" ;;
  *) here="." ;;
esac

if ! command -v python3 >/dev/null 2>&1; then
  echo "knowledge-base: python3 was not found, so the session brief was skipped." >&2
  exit 0
fi

# -I keeps the environment and the working directory out of the import path. -B writes no bytecode into the plugin.
exec python3 -I -B "$here/session-brief.py"
