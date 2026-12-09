#!/usr/bin/env python3
"""session-brief: SessionStart hook, off by default.

Prints one short block into the session's context: the wiki hub's open actions and the pages past their
freshness limit. Turn it on with "session_brief": true in .claude/project-knowledge-base.json. It reads files
only, never the network, and never blocks the session: any problem prints one line and exits 0.
"""
import datetime
import json
import os
import re
import sys

SETTINGS_FILE = os.path.join(".claude", "project-knowledge-base.json")
DEFAULTS = {
    "wiki_dir": "docs/wiki",
    "hub": "HOME.md",
    "index": "index.md",
    "stale_after_days": 90,
    "research_stale_after_days": 30,
    "ignore": [],
    "session_brief": False,
}
NO_AGE = {"decisions", "lessons", "history", "index"}
SHOWN = 5
TAG = "[knowledge-base]"


def project_root():
    root = os.environ.get("CLAUDE_PROJECT_DIR")
    if root:
        return root
    try:
        event = json.load(sys.stdin)
        if isinstance(event, dict) and isinstance(event.get("cwd"), str):
            return event["cwd"]
    except (ValueError, OSError):
        pass
    return os.getcwd()


def load_settings(root):
    with open(os.path.join(root, SETTINGS_FILE), encoding="utf-8") as handle:
        raw = json.load(handle)
    settings = dict(DEFAULTS)
    for key, default in DEFAULTS.items():
        value = raw.get(key, default) if isinstance(raw, dict) else default
        if isinstance(default, bool):
            ok = isinstance(value, bool)
        elif isinstance(default, int):
            ok = isinstance(value, int) and not isinstance(value, bool) and value > 0
        elif isinstance(default, list):
            ok = isinstance(value, list) and all(isinstance(v, str) for v in value)
        else:
            ok = isinstance(value, str) and value != ""
        settings[key] = value if ok else default
    return settings


def glob_to_regex(glob):
    pattern = glob[:-1] + "/**" if glob.endswith("/") else glob
    out = ""
    i = 0
    while i < len(pattern):
        char = pattern[i]
        if pattern.startswith("**", i):
            out += ".*"
            i += 2
            if pattern[i:i + 1] == "/":
                i += 1
            continue
        out += "[^/]*" if char == "*" else "[^/]" if char == "?" else re.escape(char)
        i += 1
    return re.compile("^" + out + "$")


def pages(wiki, ignore):
    rules = [glob_to_regex(g) for g in ignore]
    for folder, dirs, files in os.walk(wiki):
        rel_dir = os.path.relpath(folder, wiki).replace(os.sep, "/")
        rel_dir = "" if rel_dir == "." else rel_dir + "/"
        dirs[:] = sorted(d for d in dirs if not d.startswith(".") and d != "node_modules"
                         and not any(r.match(rel_dir + d) for r in rules))
        for name in sorted(files):
            rel = rel_dir + name
            if name.lower().endswith(".md") and not any(r.match(rel) for r in rules):
                yield rel


def front_matter(path):
    fields = {}
    with open(path, encoding="utf-8", errors="replace") as handle:
        if handle.readline().rstrip("\r\n") != "---":
            return fields
        for line in handle:
            line = line.rstrip("\r\n")
            if line == "---":
                break
            match = re.match(r"^([A-Za-z_][\w-]*):\s*(.*)$", line)
            if match:
                fields[match.group(1)] = match.group(2).strip().strip("\"'")
    return fields


def open_actions(hub_text):
    actions = []
    inside = False
    for line in hub_text.splitlines():
        if line.startswith("## "):
            inside = bool(re.match(r"^##\s+open actions\b", line, re.I))
            continue
        if inside:
            match = re.match(r"^\s*[-*]\s+\[ \]\s+(.*)$", line)
            if match:
                actions.append(match.group(1).strip())
    return actions


def today():
    pinned = os.environ.get("KB_TODAY", "")
    try:
        return datetime.date.fromisoformat(pinned)
    except ValueError:
        return datetime.date.today()


def stale_pages(wiki, settings, now):
    found = []
    for rel in pages(wiki, settings["ignore"]):
        if rel == settings["index"]:
            continue
        meta = front_matter(os.path.join(wiki, rel))
        if meta.get("status") == "historical" or meta.get("kind") in NO_AGE:
            continue
        try:
            checked = datetime.date.fromisoformat(meta.get("last_verified", ""))
        except ValueError:
            continue
        limit = settings["research_stale_after_days"] if meta.get("kind") == "research" else settings["stale_after_days"]
        age = (now - checked).days
        if age > limit:
            found.append((rel, meta["last_verified"], age, limit))
    return found


def capped(lines, more):
    out = lines[:SHOWN]
    if len(lines) > SHOWN:
        out.append("- and %d more: %s" % (len(lines) - SHOWN, more))
    return out


def main():
    root = project_root()
    try:
        settings = load_settings(root)
    except (ValueError, OSError) as error:
        sys.stderr.write("knowledge-base: %s could not be read (%s). No brief.\n" % (SETTINGS_FILE, error))
        return
    if settings["session_brief"] is not True:
        return
    wiki = os.path.join(root, settings["wiki_dir"])
    hub_rel = os.path.join(settings["wiki_dir"], settings["hub"]).replace(os.sep, "/")
    hub = os.path.join(wiki, settings["hub"])
    if not os.path.isfile(hub):
        print("%s no hub at %s. Set up the knowledge base, or fix wiki_dir and hub in %s."
              % (TAG, hub_rel, SETTINGS_FILE.replace(os.sep, "/")))
        return
    with open(hub, encoding="utf-8", errors="replace") as handle:
        actions = open_actions(handle.read())
    stale = stale_pages(wiki, settings, today())
    if not actions and not stale:
        print("%s %s: no open actions, nothing stale." % (TAG, hub_rel))
        return
    out = ["%s %s: %d open action%s, %d stale page%s" % (
        TAG, hub_rel, len(actions), "" if len(actions) == 1 else "s", len(stale), "" if len(stale) == 1 else "s")]
    if actions:
        out.append("Open actions:")
        out += capped(["- " + a for a in actions], "see the hub")
    if stale:
        out.append("Stale (re-check, then update last_verified):")
        out += capped(["- %s: last verified %s, %d days ago (limit %d)" % s for s in stale], "run kb-check")
    print("\n".join(out))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:  # noqa: BLE001 - a brief must never stop a session
        sys.stderr.write("knowledge-base: session brief failed (%s). Nothing was shown.\n" % error)
    sys.exit(0)
