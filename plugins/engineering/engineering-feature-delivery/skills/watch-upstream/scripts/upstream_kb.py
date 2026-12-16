#!/usr/bin/env python3
"""Keep a local knowledge base of upstream git checkouts fresh.

Usage:
  upstream_kb.py [--project DIR] refresh [--if-stale-hours N] [--no-fetch]
  upstream_kb.py [--project DIR] status
  upstream_kb.py [--project DIR] acknowledge

Settings: the "upstream" block of .claude/engineering-feature-delivery.json in the project.
  checkouts    folder holding one git checkout, or one per subfolder (default .upstream)
  kb           folder for the generated knowledge base, relative, inside the project (default .upstream-kb)
  max_commits  commits listed per repository in CHANGES.md (default 50)
Standard library only.
"""
import argparse
import datetime
import json
import os
from stat import S_ISLNK
import subprocess
import sys

DEFAULTS = {"checkouts": ".upstream", "kb": ".upstream-kb", "max_commits": 50}
OPPORTUNITIES_HEADER = (
    "# Upstream opportunities\n\n"
    "One entry per lead. Status: candidate, adopted, rejected or obsolete.\n"
)


def settings(project):
    cfg = dict(DEFAULTS)
    path = os.path.join(project, ".claude", "engineering-feature-delivery.json")
    if os.path.exists(path):
        try:
            with open(path) as f:
                cfg.update(json.load(f).get("upstream", {}))
        except (OSError, ValueError) as e:
            print(f"warning: cannot read {path}: {e}. Using defaults.", file=sys.stderr)
    cfg["checkouts"] = os.path.join(project, cfg["checkouts"])
    cfg["kb"] = os.path.join(project, kb_folder(cfg["kb"]))
    cfg["project"] = project
    return cfg


class LinkRefused(Exception):
    pass


class BadSetting(Exception):
    pass


def kb_folder(value):
    """The kb setting, normalised once: a relative folder inside the project, never absolute or with '..'."""
    parts = str(value).replace("\\", "/").split("/") if isinstance(value, str) else None
    if not value or parts is None or os.path.isabs(value) or os.pardir in parts:
        raise BadSetting(f"the kb setting {value!r} must be a relative folder inside the project, without '..'.")
    folder = os.path.normpath(value)
    if folder == os.curdir:
        raise BadSetting(f"the kb setting {value!r} must name a folder below the project root.")
    return folder


def refuse_links(path, root):
    """Return `path` as an absolute path after checking it: raise LinkRefused when it is outside
    `root`, or when it or a folder between `root` and it is a symlink. Open only the returned path."""
    path = os.path.abspath(path)
    root = os.path.abspath(root)
    rel = os.path.relpath(path, root)
    if rel == os.pardir or rel.startswith(os.pardir + os.sep) or os.path.isabs(rel):
        raise LinkRefused(f"{path} is outside {root}. Refusing to write there.")
    at = root
    for part in [p for p in rel.split(os.sep) if p and p != os.curdir]:
        at = os.path.join(at, part)
        try:
            mode = os.lstat(at).st_mode
        except FileNotFoundError:
            return path
        if S_ISLNK(mode):
            raise LinkRefused(f"{at} is a symlink. Refusing to write through it. Remove the link and run again.")
    return path


def write_text(path, text, root, create_only=False):
    """Write `text` to `path` without following a symlink: lstat every folder from `root` down,
    create a new file exclusively, and open an existing one with O_NOFOLLOW."""
    path = refuse_links(path, root)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    flags = os.O_WRONLY | getattr(os, "O_NOFOLLOW", 0)
    if create_only or not os.path.lexists(path):
        flags |= os.O_CREAT | os.O_EXCL
    else:
        flags |= os.O_TRUNC
    fd = os.open(path, flags, 0o644)
    with os.fdopen(fd, "w") as f:
        f.write(text)


def git(repo, *args):
    r = subprocess.run(["git", "-C", repo, *args], capture_output=True, text=True)
    return r.returncode, r.stdout.strip(), r.stderr.strip()


def is_repo(path):
    return os.path.exists(os.path.join(path, ".git"))


def find_repos(root):
    if not os.path.isdir(root):
        return []
    if is_repo(root):
        return [(os.path.basename(os.path.realpath(root)), os.path.realpath(root))]
    found = []
    for name in sorted(os.listdir(root)):
        path = os.path.realpath(os.path.join(root, name))
        if os.path.isdir(path) and is_repo(path):
            found.append((name, path))
    return found


def remote_ref(repo):
    code, out, _ = git(repo, "rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}")
    if code == 0 and out:
        return out
    code, out, _ = git(repo, "symbolic-ref", "--short", "refs/remotes/origin/HEAD")
    return out if code == 0 and out else None


def load(path, default):
    try:
        with open(path) as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def save(path, data, root):
    write_text(path, json.dumps(data, indent=2, sort_keys=True) + "\n", root)


def now():
    return datetime.datetime.now(datetime.timezone.utc)


def age_hours(stamp):
    return (now() - datetime.datetime.fromisoformat(stamp)).total_seconds() / 3600


def unreviewed(path, base, head):
    if not base:
        return None
    code, out, _ = git(path, "rev-list", "--count", f"{base}..{head}")
    return int(out) if code == 0 and out.isdigit() else None


def refresh(cfg, stale_hours, fetch):
    kb = refuse_links(cfg["kb"], cfg["project"])
    os.makedirs(kb, exist_ok=True)
    state = load(os.path.join(kb, "state.json"), {})
    if stale_hours is not None and state.get("refreshed_at"):
        age = age_hours(state["refreshed_at"])
        if age < stale_hours:
            print(f"fresh: refreshed {age:.1f}h ago. Nothing to do.")
            return 0
    repos = find_repos(cfg["checkouts"])
    if not repos:
        print(f"no git checkouts under {cfg['checkouts']}. Clone or link the upstream repository there.",
              file=sys.stderr)
        return 1
    reviewed = load(os.path.join(kb, "reviewed.json"), {})
    heads, sections, stuck, total = {}, [], [], 0
    for name, path in repos:
        if fetch:
            code, _, err = git(path, "fetch", "--quiet", "--prune")
            if code:
                stuck.append(f"- {name}: fetch failed: {err}")
        ref = remote_ref(path)
        if not ref:
            stuck.append(f"- {name}: no remote branch to track")
            continue
        _, head, _ = git(path, "rev-parse", ref)
        heads[name] = {"ref": ref, "head": head}
        _, dirty, _ = git(path, "status", "--porcelain")
        _, ahead, _ = git(path, "rev-list", "--count", f"{ref}..HEAD")
        if dirty or ahead not in ("", "0"):
            stuck.append(f"- {name}: local changes or commits, left alone")
        else:
            code, _, err = git(path, "merge", "--ff-only", "--quiet", ref)
            if code:
                stuck.append(f"- {name}: fast-forward failed: {err}")
        base = reviewed.get(name, {}).get("head")
        count = unreviewed(path, base, head)
        limit = f"-{int(cfg['max_commits'])}"
        if base == head:
            body = "No new commits since the last review."
        elif count is None:
            note = "No review baseline yet." if not base else "Review baseline missing upstream (history rewritten)."
            _, log, _ = git(path, "log", "--oneline", "--no-merges", limit, head)
            body = f"{note} Latest commits:\n\n```\n{log}\n```"
        else:
            total += count
            _, log, _ = git(path, "log", "--oneline", "--no-merges", limit, f"{base}..{head}")
            _, stat, _ = git(path, "diff", "--shortstat", base, head)
            body = f"{count} unreviewed commits. {stat}\n\n```\n{log}\n```"
        sections.append(f"## {name} ({ref} at {head[:12]})\n\n{body}\n")
    stamp = now().isoformat(timespec="seconds")
    lines = [f"# Upstream changes\n\nRefreshed {stamp}. Compared with the last acknowledged heads.\n"]
    lines += sections
    if stuck:
        lines.append("## Checkouts not at their remote branch\n\n" + "\n".join(stuck) + "\n")
    write_text(os.path.join(kb, "CHANGES.md"), "\n".join(lines), cfg["project"])
    save(os.path.join(kb, "state.json"), {"refreshed_at": stamp, "heads": heads}, cfg["project"])
    opportunities = os.path.join(kb, "OPPORTUNITIES.md")
    if not os.path.lexists(opportunities):
        write_text(opportunities, OPPORTUNITIES_HEADER, cfg["project"], create_only=True)
    print(f"refreshed {len(heads)} repositories, {total} unreviewed commits, {len(stuck)} warnings. "
          f"Read {os.path.join(kb, 'CHANGES.md')}")
    return 0


def status(cfg):
    state = load(os.path.join(cfg["kb"], "state.json"), {})
    if not state.get("refreshed_at"):
        print("upstream: never refreshed. Run refresh.")
        return 0
    reviewed = load(os.path.join(cfg["kb"], "reviewed.json"), {})
    paths = dict(find_repos(cfg["checkouts"]))
    parts = []
    for name, info in sorted(state.get("heads", {}).items()):
        base = reviewed.get(name, {}).get("head")
        count = unreviewed(paths.get(name, ""), base, info["head"]) if name in paths else None
        parts.append(f"{name} {'unreviewed' if count is None else count}")
    print(f"upstream: refreshed {age_hours(state['refreshed_at']):.1f}h ago; " + ", ".join(parts))
    return 0


def acknowledge(cfg):
    state = load(os.path.join(cfg["kb"], "state.json"), {})
    if not state.get("heads"):
        print("nothing to acknowledge. Run refresh first.", file=sys.stderr)
        return 1
    save(os.path.join(cfg["kb"], "reviewed.json"), state["heads"], cfg["project"])
    print(f"acknowledged {len(state['heads'])} repositories at their refreshed heads.")
    return 0


def main():
    parser = argparse.ArgumentParser(description="Keep a local upstream knowledge base fresh.")
    parser.add_argument("--project", default=".", help="project root (default: current folder)")
    sub = parser.add_subparsers(dest="command", required=True)
    r = sub.add_parser("refresh", help="fetch, fast-forward clean checkouts, write CHANGES.md")
    r.add_argument("--if-stale-hours", type=float, default=None)
    r.add_argument("--no-fetch", action="store_true")
    sub.add_parser("status", help="one line for session start")
    sub.add_parser("acknowledge", help="mark the refreshed heads as reviewed")
    args = parser.parse_args()
    try:
        cfg = settings(os.path.abspath(args.project))
        if args.command == "refresh":
            return refresh(cfg, args.if_stale_hours, not args.no_fetch)
        if args.command == "status":
            return status(cfg)
        return acknowledge(cfg)
    except (LinkRefused, BadSetting) as e:
        print(f"error: {e}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
