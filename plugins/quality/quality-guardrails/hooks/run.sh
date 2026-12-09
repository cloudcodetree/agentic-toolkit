#!/usr/bin/env bash
# Launcher for every guardrails hook: run.sh <hook-name>
#
# Hands the hook event on stdin to hooks/<hook-name>.py. Fails open and loud:
# with no python3 it prints one line and lets the call through, and at session
# start it says so in the session's context.
# Uses no external commands, so it works on a bare PATH.

hook="${1:-}"
case "$0" in
  */*) here="${0%/*}" ;;
  *) here="." ;;
esac
script="$here/$hook.py"

if [ -z "$hook" ] || [ ! -f "$script" ]; then
  echo "guardrails: no hook named '$hook'. Nothing was checked." >&2
  exit 0
fi

# An opt-in hook cannot be on without a settings file, so it needs no interpreter.
case "$hook" in
  token-guard|quality-gate|audit-log|format-on-edit)
    if [ -n "${CLAUDE_PROJECT_DIR:-}" ] && [ ! -f "$CLAUDE_PROJECT_DIR/.claude/quality-guardrails.json" ]; then
      exit 0
    fi
    ;;
esac

if ! command -v python3 >/dev/null 2>&1; then
  if [ "$hook" = "session-context" ]; then
    echo "[guardrails] python3 was not found, so no guard is running in this session. Install python3 to turn the guards on."
  fi
  echo "guardrails/$hook: python3 was not found, so nothing was checked. The call was let through." >&2
  exit 0
fi

# -I keeps the environment and the working directory out of the import path. -B writes no bytecode into the plugin.
exec python3 -I -B "$script"
