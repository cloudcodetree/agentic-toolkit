#!/usr/bin/env python3
"""PostToolUse hook: when a tool call writes an image into the keyframes folder,
remind Claude that the continuity review must pass before any motion test or video spend.

Reads the tool call as JSON on stdin. Never blocks. Fails open: on bad input it
prints one line to stderr and exits 0.

Settings: .claude/content-ai-video.json in the project
  { "paths": { "keyframes": "keyframes" }, "hooks": { "keyframeReminder": true } }
"""
import json
import os
import re
import shlex
import sys

IMAGE_EXT = (".png", ".jpg", ".jpeg", ".webp", ".tif", ".tiff")
COPY_VERBS = {"cp", "mv", "install", "rsync", "ln", "ditto"}
OUTPUT_FLAGS = {"-o", "--output", "--out", "-O"}
DEFAULT_DIR = "keyframes"


def load_settings(project_dir):
    path = os.path.join(project_dir, ".claude", "content-ai-video.json")
    if not os.path.isfile(path):
        return DEFAULT_DIR, True
    try:
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, ValueError) as exc:
        print(f"content-ai-video keyframe-reminder: cannot read {path} ({exc}); using defaults", file=sys.stderr)
        return DEFAULT_DIR, True
    paths = data.get("paths") if isinstance(data, dict) else None
    hooks = data.get("hooks") if isinstance(data, dict) else None
    folder = paths.get("keyframes", DEFAULT_DIR) if isinstance(paths, dict) else DEFAULT_DIR
    enabled = hooks.get("keyframeReminder", True) if isinstance(hooks, dict) else True
    return str(folder).strip("/") or DEFAULT_DIR, bool(enabled)


def in_folder(token, folder, project_dir):
    """True when token is a path inside folder (relative or absolute)."""
    tok = token.strip("'\"")
    if tok.startswith(project_dir.rstrip("/") + "/"):
        tok = tok[len(project_dir.rstrip("/")) + 1:]
    while tok.startswith("./"):
        tok = tok[2:]
    return tok == folder or tok.startswith(folder + "/")


def is_image_or_dir(token, folder, project_dir):
    tok = token.strip("'\"").rstrip("/")
    if tok.lower().endswith(IMAGE_EXT):
        return True
    rel = tok
    if rel.startswith(project_dir.rstrip("/") + "/"):
        rel = rel[len(project_dir.rstrip("/")) + 1:]
    while rel.startswith("./"):
        rel = rel[2:]
    return rel == folder


def bash_targets(command, folder, project_dir):
    hits = []
    # Redirects into the folder: > keyframes/x.png
    for m in re.finditer(r">{1,2}\s*(['\"]?[^\s;&|'\">]+)", command):
        target = m.group(1)
        if in_folder(target, folder, project_dir) and target.lower().strip("'\"").endswith(IMAGE_EXT):
            hits.append(target.strip("'\""))
    for segment in re.split(r"&&|\|\||;|\|", command):
        try:
            tokens = shlex.split(segment)
        except ValueError:
            tokens = segment.split()
        if not tokens:
            continue
        while tokens and (tokens[0] in ("sudo", "env") or "=" in tokens[0]):
            tokens = tokens[1:]
        if not tokens:
            continue
        verb = os.path.basename(tokens[0])
        if verb in COPY_VERBS and len(tokens) > 1:
            dest = tokens[-1]
            if in_folder(dest, folder, project_dir) and is_image_or_dir(dest, folder, project_dir):
                hits.append(dest)
        for i, tok in enumerate(tokens[:-1]):
            if tok in OUTPUT_FLAGS:
                nxt = tokens[i + 1]
                if in_folder(nxt, folder, project_dir) and nxt.lower().endswith(IMAGE_EXT):
                    hits.append(nxt)
    return hits


def main():
    raw = sys.stdin.read()
    try:
        event = json.loads(raw)
    except ValueError:
        print("content-ai-video keyframe-reminder: stdin is not JSON; skipping", file=sys.stderr)
        return 0
    if not isinstance(event, dict):
        return 0
    project_dir = os.environ.get("CLAUDE_PROJECT_DIR") or event.get("cwd") or os.getcwd()
    folder, enabled = load_settings(project_dir)
    if not enabled:
        return 0

    tool = event.get("tool_name", "")
    tool_input = event.get("tool_input") or {}
    hits = []
    if tool == "Bash":
        hits = bash_targets(str(tool_input.get("command", "")), folder, project_dir)
    elif tool in ("Write", "Edit", "MultiEdit", "NotebookEdit"):
        path = str(tool_input.get("file_path", ""))
        if in_folder(path, folder, project_dir) and path.lower().endswith(IMAGE_EXT):
            hits = [path]
    if not hits:
        return 0

    message = (
        f"content-ai-video: keyframe files changed ({', '.join(sorted(set(hits)))}). "
        "Run /content-ai-video:review-continuity keyframes and get a continuity PASS before any "
        "motion test or video render. No video spend on unreviewed frames."
    )
    print(json.dumps({
        "hookSpecificOutput": {
            "hookEventName": "PostToolUse",
            "additionalContext": message,
        }
    }))
    return 0


if __name__ == "__main__":
    sys.exit(main())
