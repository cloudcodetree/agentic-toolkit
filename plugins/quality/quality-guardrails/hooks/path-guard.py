#!/usr/bin/env python3
"""path-guard: PreToolUse on Write, Edit, MultiEdit, NotebookEdit and Bash.

Refuses a write to a path that tools should not change:
- a production config file (name patterns, on by default)
- the guardrails settings, state and plugin files, unless the session was started
  with GUARDRAILS_UNLOCK=1 in its environment (on by default). Removing, moving or
  replacing a folder that holds one of them is refused the same way.
- opt-in: any tracked or new file in the main checkout, so edits happen in a worktree
- always, even with path_guard off: the user's trust record and a `guardrails-trust` call
  that could pass --yes, so a session cannot trust the commands its own project chose.
  guardrails-trust --yes also asks at the terminal, which a tool call does not have.

For Bash it reads the command the way a shell does and checks redirect targets
and the arguments of common file tools (tee, cp, mv, rm, rsync, ln, sed -i,
find -delete and the like). A command that makes links, or may, is not parsed for
meaning: every word is read as a path from every folder it could be read from.
The whole check runs under one deadline that refuses when it passes.
Settings: `path_guard` in `.claude/quality-guardrails.json`.
"""
import fnmatch
import glob
import os
import re
import signal
import stat
import sys
import time

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
import guardlib  # noqa: E402
import shellparse  # noqa: E402
import trust  # noqa: E402

HOOK = "path-guard"
SETTINGS = ".claude/quality-guardrails.json"
GLOB_LIMIT = 200
WALK_LIMIT = 5000       # files listed in a guarded folder to test against `find -delete` name tests
PROJECT_WALK_LIMIT = 50000  # files looked at in the project for a production file a hard link shares
HOOK_SECONDS = 8        # longest one call may take to check, globs and walks included, well under the 15 s timeout

_KNOWN_VARIABLE = re.compile(r"\$(HOME|PWD|CLAUDE_PROJECT_DIR)(?![A-Za-z0-9_])")
_UNREADABLE = re.compile(r"\$[A-Za-z_][A-Za-z0-9_]*|\$.?|`|" + re.escape(shellparse.DYNAMIC))
_TOKEN_BREAKS = re.compile(r"[\s;|&<>()'\"=`]+")


_deadline = None    # time.monotonic() value the check must finish by, set only where there is no SIGALRM


def past_deadline():
    return _deadline is not None and time.monotonic() > _deadline


def inside(path, folder):
    """True when path is the folder or lies in it. Case is ignored, as on a case-blind file system."""
    path, folder = path.lower(), folder.lower().rstrip(os.sep)
    return path == folder or path.startswith(folder + os.sep)


def hard_linked(path):
    """(device, inode) of an existing regular file that has more than one name, else None."""
    try:
        info = os.stat(path)
    except (OSError, ValueError):
        return None
    if not stat.S_ISREG(info.st_mode) or info.st_nlink < 2:
        return None
    return (info.st_dev, info.st_ino)


def files_under(path, keep=None, limit=WALK_LIMIT):
    """Regular files at or under a path, as (path, (device, inode)), with no symlink followed.

    `keep` filters by path before the file is read. None when there are more than `limit` to look at,
    or the call's deadline passes first.
    """
    try:
        info = os.lstat(path)
    except (OSError, ValueError):
        return []
    if stat.S_ISREG(info.st_mode):
        return [(path, (info.st_dev, info.st_ino))]
    if not stat.S_ISDIR(info.st_mode):
        return []
    found, seen = [], 0
    for folder, dirs, files in os.walk(path):
        dirs[:] = [name for name in dirs if name != ".git"]
        if past_deadline():
            return None
        for name in files:
            seen += 1
            if seen > limit:
                return None
            full = os.path.join(folder, name)
            if keep is not None and not keep(full):
                continue
            try:
                entry = os.lstat(full)
            except OSError:
                continue
            if stat.S_ISREG(entry.st_mode):
                found.append((full, (entry.st_dev, entry.st_ino)))
    return found


class Guard(object):
    def __init__(self, event, settings, root):
        self.rules = settings["path_guard"]
        if not self.rules["enabled"]:
            # Off, it still guards the trust record: the repository's settings cannot switch that off.
            self.rules = dict(self.rules, production_patterns=[], protect_settings=False,
                              main_checkout_read_only=False)
        self.root = root
        self.cwd = guardlib.session_dir(event)
        self.unlocked = os.environ.get(guardlib.UNLOCK_VARIABLE) == "1"
        self.own = [
            (os.path.join(root, guardlib.SETTINGS_FILE), "the guardrails settings file"),
            (os.path.join(root, guardlib.STATE_DIR), "the guardrails state folder"),
            (guardlib.plugin_dir(), "the guardrails plugin's own files"),
        ]
        self.always = [(trust.record_path(), "the guardrails trust record")]
        self._main = False      # main checkout of the session's repository, found on first use
        self._walked = set()    # folders a link is made to, each walked once
        self.pending = []       # inode checks, run by finish() once every name has been checked
        self._inodes = None

    def guarded(self):
        """The paths this session may not write, with a label for each."""
        if self.unlocked:
            return []
        return (self.own if self.rules["protect_settings"] else []) + self.always

    # ---- replies ----

    def deny_own(self, what, shown, label):
        guardlib.deny(
            "path-guard blocked %s '%s': it is part of %s, and a guard's own settings change only on the user's "
            "say. Ask the user to make this change, or to start the session with %s=1 in its environment. "
            "Setting the variable inside a command does not unlock it."
            % (what, shown, label, guardlib.UNLOCK_VARIABLE))

    def deny_holder(self, what, shown, label):
        guardlib.deny(
            "path-guard blocked %s '%s': it holds %s, so removing, moving or replacing it would switch the guards "
            "off, and a guard's own settings change only on the user's say. Name the files inside it that you "
            "mean to change instead, or ask the user to make this change, or to start the session with %s=1 in "
            "its environment." % (what, shown, label, guardlib.UNLOCK_VARIABLE))

    def deny_production(self, what, shown, pattern):
        guardlib.deny(
            "path-guard blocked %s '%s': it matches the production config pattern '%s', and a wrong value there "
            "reaches live users. Change production config through the project's deploy process, or ask the "
            "user to make this edit. If this file is safe to edit here, the project can change "
            "path_guard.production_patterns in %s." % (what, shown, pattern, SETTINGS))

    # ---- checks ----

    def check(self, target, folder, what, how="path", names=None):
        """Check one path a shell command writes, as the command wrote it. `how` comes from shellparse.write_targets."""
        if not target:
            return
        known = {"HOME": os.path.expanduser("~"), "PWD": folder, "CLAUDE_PROJECT_DIR": self.root}
        target = _KNOWN_VARIABLE.sub(lambda match: known[match.group(1)], target)
        if shellparse.is_dynamic(target):
            if how != "into":     # a copy into a folder held in a variable: where it lands is not readable
                self.check_name(target, what, how != "dest")
            return
        raw = os.path.join(folder, os.path.expanduser(target))
        if how == "into" and not (os.path.isdir(os.path.dirname(raw))
                                  or os.path.isdir(os.path.dirname(os.path.normpath(raw)))):
            return      # the copy's destination is a file, so nothing lands under it
        if any(char in target for char in "*?["):
            for count, match in enumerate(glob.iglob(raw)):
                if count >= GLOB_LIMIT:
                    break
                if past_deadline():
                    deny_late()
                self.check_one(match, what, how, names)
            return
        self.check_one(raw, what, how, names)

    def check_one(self, raw, what, how="path", names=None):
        """Refuse when a path, as written or after links are resolved, is a guarded path or holds one.
        Links are resolved on the path as given, before `..` is folded, and on the folded form too:
        `..` after a symlinked folder climbs from the real folder."""
        written = os.path.normpath(raw)
        for real in sorted(set([os.path.realpath(raw), os.path.realpath(written)])):
            self.check_resolved(written, real, what, how, names)

    def check_resolved(self, written, real, what, how, names):
        shown = guardlib.relative(written, self.root)
        for path, label in self.guarded():
            if inside(written, path) or inside(real, os.path.realpath(path)):
                self.deny_own(what, shown, label)
            if self.holds(written, real, path, how, names):
                self.deny_holder(what, shown, label)
        for candidate in (written, real):
            pattern = guardlib.listed(guardlib.relative(candidate, self.root), self.rules["production_patterns"])
            if pattern:
                self.deny_production(what, shown, pattern)
        key = hard_linked(real)
        if key:
            self.pending.append(("file", key, what, shown))
        if self.rules["main_checkout_read_only"]:
            self.check_main(real, shown, what)

    def production(self, path):
        """The production pattern a path matches, read relative to the project, or None."""
        patterns = self.rules["production_patterns"]
        return guardlib.listed(guardlib.relative(path, self.root), patterns) if patterns else None

    def inodes(self, what, shown):
        """(guarded inodes to labels, production inodes to patterns), built once per call. Refuses when a walk
        passes its file limit."""
        if self._inodes is None:
            guarded = {}
            for path, label in self.guarded():
                found = files_under(os.path.realpath(path), None, WALK_LIMIT)
                if found is None:
                    self.deny_unchecked(what, shown, label)
                for _, key in found:
                    guarded.setdefault(key, label)
            production = {}
            if self.rules["production_patterns"]:
                found = files_under(self.root, lambda full: self.production(full) is not None,
                                    PROJECT_WALK_LIMIT)
                if found is None:
                    self.deny_unchecked(what, shown, "the project")
                for full, key in found:
                    production.setdefault(key, self.production(full))
            self._inodes = (guarded, production)
        return self._inodes

    def finish(self):
        """Run the inode checks, after every name was checked: a file with several names is the file it shares."""
        for kind, item, what, shown in self.pending:
            guarded, production = self.inodes(what, shown)
            if kind == "file":
                keys = [item]
            else:       # a folder a link is made to: every file in it gets a second name
                found = files_under(item, None, PROJECT_WALK_LIMIT)
                if found is None:
                    self.deny_unchecked(what, shown, "that folder")
                for full, _ in found:
                    pattern = self.production(full)
                    if pattern:
                        self.deny_production(what, guardlib.relative(full, self.root), pattern)
                keys = [key for _, key in found]
            for key in keys:
                if key in guarded:
                    self.deny_own(what, shown, guarded[key])
                if key in production:
                    self.deny_production(what, shown, production[key])

    def check_link_command(self, command, folder):
        """A command that makes, or may make, links. Its words are not parsed for meaning: every one is read
        as a path, against every folder it could be read from, and any that leads somewhere guarded refuses."""
        if command.dynamic_tail:
            guardlib.deny(
                "path-guard blocked this command: it makes links, or may, and some of its paths arrive at run time "
                "(xargs), so the guard cannot tell what the links would point at. Write each path out in full.")
        for word in command.argv[1:]:
            if not word or shellparse.is_dynamic(word) or _PATTERN.search(word):
                guardlib.deny(
                    "path-guard blocked this command: it makes links, or may, and '%s' holds a variable, a command, "
                    "a glob or a brace, so the guard cannot tell what the links would point at. Write each path "
                    "out in full." % word)
        values = [os.path.expanduser(value) for value in link_values(command.argv[1:])]
        bases = set([folder])
        for value in values:
            raw = os.path.join(folder, value)
            for named in (os.path.normpath(raw), os.path.realpath(raw)):
                bases.update([named, os.path.dirname(named)])
            parts = value.split(os.sep)
            for end in range(1, len(parts)):     # each parent folder the value passes through
                prefix = os.sep.join(parts[:end])
                if prefix:
                    bases.add(os.path.realpath(os.path.join(folder, prefix)))
        bases.update([os.path.realpath(base) for base in list(bases)])
        paths = set()
        for value in values:
            for base in bases:
                raw = os.path.join(base, value)
                paths.update([os.path.normpath(raw), os.path.realpath(raw)])
            if past_deadline():
                deny_late()
        for path in sorted(paths):
            self.check_link_path(path, "this command's link to")

    def check_link_path(self, named, what):
        real = os.path.realpath(named)
        shown = guardlib.relative(named, self.root)
        for path, label in self.guarded():
            held = os.path.realpath(path)
            if inside(named, path) or inside(real, held) or inside(path, named) or inside(held, real):
                self.deny_own(what, shown, label)
        for candidate in (named, real):
            pattern = self.production(candidate)
            if pattern:
                self.deny_production(what, shown, pattern)
        if os.path.isdir(real):
            if real not in self._walked:
                self._walked.add(real)
                self.pending.append(("folder", real, what, shown))
        else:
            key = hard_linked(real)
            if key:
                self.pending.append(("file", key, what, shown))

    def deny_unchecked(self, what, shown, label):
        guardlib.deny(
            "path-guard blocked %s '%s': the file has more than one name, or the link would give files a second "
            "name, and the guard could not check %s in time or within its file limit for a guarded or production "
            "file with the same name. Write to a file with a single name, or ask the user to make this change."
            % (what, shown, label))

    def holds(self, written, real, path, how, names):
        """True when the command removes, moves or replaces a folder that holds the guarded path."""
        if how == "dest" and os.path.isdir(written) and not os.path.islink(written):
            return False    # a copy into an existing folder leaves the rest of it alone
        if not (inside(path, written) or inside(os.path.realpath(path), real)):
            return False
        if how != "find" or names is None:
            return True
        # `find -delete` with name tests: it removes only the files those tests match.
        found = guarded_names(path)
        return found is None or any(
            all(fnmatch.fnmatchcase(name.lower() if fold else name, pattern.lower() if fold else pattern)
                for pattern, fold in names)
            for name in found)

    def check_name(self, target, what, whole=True):
        """A path whose folder is a variable: check the part that can be read, from the last slash on."""
        tail = _UNREADABLE.split(target)[-1]
        if not tail.startswith("/"):
            return      # the file name itself is not readable
        if not self.unlocked:
            folded = tail.lower().rstrip("/")
            record = trust.RECORD_NAME.lower()
            if folded.endswith("/" + record):
                self.deny_own(what, target, "the guardrails trust record")
            if whole and folded.endswith("/" + os.path.basename(os.path.dirname(trust.record_path())).lower()):
                self.deny_holder(what, target, "the guardrails trust record")
        if self.rules["protect_settings"] and not self.unlocked:
            folded = tail.lower() + "/"
            if (folded.endswith("/" + guardlib.posix(guardlib.SETTINGS_FILE) + "/")
                    or "/" + guardlib.posix(guardlib.STATE_DIR) + "/" in folded):
                self.deny_own(what, target, "the guardrails settings")
            holder = "/" + guardlib.posix(os.path.dirname(guardlib.SETTINGS_FILE))
            if whole and folded.rstrip("/").endswith(holder):
                self.deny_holder(what, target, "the guardrails settings")
        pattern = guardlib.listed(tail.lstrip("/"), self.rules["production_patterns"])
        if pattern:
            self.deny_production(what, target, pattern)

    def main_checkout(self):
        if self._main is False:
            self._main = None
            common = guardlib.git(["rev-parse", "--git-common-dir"], self.cwd)
            if common and common.strip():
                common = os.path.realpath(os.path.join(self.cwd, common.strip()))
                if os.path.basename(common) == ".git":
                    self._main = os.path.dirname(common)
        return self._main

    def check_main(self, real, shown, what):
        main = self.main_checkout()
        if not main:
            return
        probe = os.path.dirname(real)
        while probe and not os.path.isdir(probe) and os.path.dirname(probe) != probe:
            probe = os.path.dirname(probe)
        top = guardlib.git(["rev-parse", "--show-toplevel"], probe)
        if not top or os.path.realpath(top.strip()) != main:
            return      # in a worktree, in another repository or outside any
        if guardlib.git(["check-ignore", "-q", real], main) is not None:
            return      # gitignored files stay writable
        guardlib.deny(
            "path-guard blocked %s '%s': it is in the main checkout, which this project keeps read-only for "
            "sessions so a half-made change never lands in the tree every session shares. Work in a worktree "
            "instead: call EnterWorktree, or run git worktree add ../<name> -b <branch>, then make the edit "
            "there. Gitignored files stay writable." % (what, shown))


# Glob and brace characters: a word holding one can stand for paths the guard would have to expand to see.
_PATTERN = re.compile(r"[*?\[\]{}]")
# rsync options that hard-link or compare against a folder. Any abbreviation counts.
_RSYNC_LINKING = ("--link-dest", "--copy-dest", "--compare-dest")
# Programs that run the tool their first word names.
_MULTI_CALL = frozenset(["busybox", "toybox", "coreutils"])
_GNU_NAMED = frozenset(["ln", "link", "cp"])


def makes_links(command):
    """True when a command makes links, or may: ln, link, cp with a link flag, rsync with a link folder, or
    a program the guard cannot name, held in a variable, made by another command or written as a pattern.
    Wrappers such as env, command, nice, sudo, exec, time and xargs are already dropped by shellparse."""
    if not command.argv:
        return False
    program = command.argv[0]
    if shellparse.is_dynamic(program) or _PATTERN.search(program):
        return True
    name, args = command.name, command.argv[1:]
    if name in _MULTI_CALL and args:
        word, args = args[0], args[1:]
        if word.startswith("--coreutils-prog"):
            word = word.split("=", 1)[1] if "=" in word else (args.pop(0) if args else "")
        if shellparse.is_dynamic(word) or _PATTERN.search(word):
            return True
        name = shellparse.base(word)
    if name[:1] == "g" and name[1:] in _GNU_NAMED:
        name = name[1:]     # GNU tools installed beside the system ones: gln, gcp
    if name in ("ln", "link"):
        return True
    options = [word for word in args if word.startswith("-") and len(word) > 1]
    if name == "cp":
        return any(word.startswith("--l") or word.startswith("--sy")
                   or (not word.startswith("--") and set(word[1:]) & set("ls")) for word in options)
    if name == "rsync":
        keys = [word.split("=", 1)[0] for word in options if word.startswith("--")]
        return any(len(key) > 2 and option.startswith(key) for key in keys for option in _RSYNC_LINKING)
    return False


def link_values(args):
    """Every word of a link-making command that could be a path: each word that is not an option, each
    long option's value, and each tail of a short option bundle, so `-sftFOLDER` yields FOLDER."""
    values, ended = [], False
    for word in args:
        if ended or not word.startswith("-") or word == "-":
            values.append(word)
        elif word == "--":
            ended = True
        elif word.startswith("--"):
            if "=" in word:
                values.append(word.split("=", 1)[1])
        else:
            i = 2
            while i < len(word) and word[i - 1].isalpha():
                if word[i:] != os.sep:
                    values.append(word[i:])
                i += 1
    return [value for value in values if value]


def guarded_names(path):
    """File names a `find -delete` could reach at or under a guarded path: the file itself, or a folder's files."""
    if not os.path.isdir(path):
        return [os.path.basename(path)]
    found = []
    for _, _, files in os.walk(path):
        found += files
        if len(found) > WALK_LIMIT:
            return None     # too many to list
    return found


_TRUST_PIECES = (trust.TRUST_COMMAND, "trust.mjs")
_TRUST_MARKS = _TRUST_PIECES + (trust.RECORD_NAME,)
_WORD_PARTS = re.compile(r"[\s=:;|&()'\"`]+")


def _mentions(text, marks):
    folded = text.lower()
    return any(mark in folded for mark in marks)


def deny_trust(why):
    guardlib.deny(
        "path-guard blocked this command: %s. %s --yes lets the hooks run the commands this project's settings "
        "chose, and only the user decides that, after reading them. Run %s with no arguments to show what it "
        "would trust, then ask the user to run %s --yes in their own terminal."
        % (why, trust.TRUST_COMMAND, trust.TRUST_COMMAND, trust.TRUST_COMMAND))


def check_trust_command(guard, parsed, raw):
    """Refuse a command that could trust the project's commands: only the user does that.

    guardrails-trust --yes asks for a yes at a terminal, which a tool call does not have. This
    is the second line: the only call allowed is a plain `guardrails-trust`, with nothing after it.
    """
    if guard.unlocked:
        return
    if parsed.unreadable and _mentions(raw, _TRUST_MARKS):
        deny_trust("it names %s, the trust record or its script, and the guard cannot read it as a command"
                   % trust.TRUST_COMMAND)
    for _, code in parsed.opaque:
        if _mentions(code, _TRUST_MARKS):
            deny_trust("inline code names %s, the trust record or its script" % trust.TRUST_COMMAND)
    for chunk in parsed.unparsed:
        if _mentions(chunk, _TRUST_MARKS):
            deny_trust("text the guard could not read as a command names %s, the trust record or its script"
                       % trust.TRUST_COMMAND)
    yes = any("--yes" in word for command in parsed.commands for word in command.argv + command.assignments)
    for command in parsed.commands:
        words = command.argv
        if words and shellparse.is_dynamic(words[0]) and yes:
            deny_trust("it runs a command whose name is held in a variable, with --yes")
        if not any(_names_piece(word) for word in words + command.assignments):
            continue
        if yes:
            deny_trust("it runs %s with --yes, directly or through a wrapper, alias or variable"
                       % trust.TRUST_COMMAND)
        if command.dynamic_tail or any(shellparse.is_dynamic(word) for word in words):
            deny_trust("it runs %s with arguments that arrive at run time" % trust.TRUST_COMMAND)


def _names_piece(word):
    """True when a word, or a part of it such as an alias or assignment value, names guardrails-trust or its script."""
    return any(os.path.basename(part) in _TRUST_PIECES for part in _WORD_PARTS.split(word.lower()) if part)


def deny_late():
    guardlib.deny(
        "path-guard blocked this call: it could not check this call within %s seconds, the time it allows for "
        "globs and folder walks. Name fewer or smaller paths, or ask the user to make this change." % HOOK_SECONDS)


def _expired(signum, frame):
    signal.setitimer(signal.ITIMER_REAL, 0)
    deny_late()


def body():
    """Check the call under one deadline that refuses when it passes. Where there is a SIGALRM a timer
    interrupts the check. Elsewhere, such as on Windows, walks and globs test a clock as they go."""
    global _deadline
    timer = hasattr(signal, "SIGALRM") and hasattr(signal, "setitimer")
    if timer:
        try:
            signal.signal(signal.SIGALRM, _expired)
            signal.setitimer(signal.ITIMER_REAL, HOOK_SECONDS)
        except (AttributeError, OSError, ValueError) as error:
            guardlib.deny(
                "path-guard blocked this call: it could not set its deadline (%s), so a slow check could run past "
                "the hook's timeout and let the call through. Ask the user to make this change." % error)
    else:
        _deadline = time.monotonic() + HOOK_SECONDS
    try:
        check_call()
    finally:
        if timer:
            signal.setitimer(signal.ITIMER_REAL, 0)


def check_call():
    event, settings, root = guardlib.start(HOOK)
    enabled = settings["path_guard"]["enabled"]
    tool = event.get("tool_name")
    data = guardlib.tool_input(event)
    guard = Guard(event, settings, root)

    if tool in guardlib.WRITE_TOOLS:
        path = data.get("file_path") or data.get("notebook_path")
        if isinstance(path, str):
            guard.check_one(os.path.join(guard.cwd, os.path.expanduser(path)), "this %s of" % tool)
            guard.finish()
        return
    if tool != "Bash" or not isinstance(data.get("command"), str):
        return
    parsed = shellparse.parse(data["command"])
    # Before the unreadable check below: with path_guard off that returns early, and the trust guard must still hold.
    check_trust_command(guard, parsed, data["command"])
    if parsed.unreadable:
        if not enabled:
            return
        guardlib.deny(
            "path-guard blocked this command: %s, so the guard cannot read which files it writes. Run the "
            "inner command directly, and pass long text in a file instead of on the command line."
            % parsed.unreadable)
    for command in parsed.commands:
        folder, _ = shellparse.resolve_dir(guard.cwd, command.dirs)
        names = shellparse.find_parts(command.argv[1:])[1] if command.name == "find" else None
        if makes_links(command):
            guard.check_link_command(command, folder)
        for target, how in shellparse.write_targets(command):
            guard.check(target, folder, "this command's write to", how, names)
    for chunk in parsed.unparsed:
        # Text the reader could not split into commands: refuse it when it names a guarded path at all.
        for token in _TOKEN_BREAKS.split(chunk):
            if token and not shellparse.is_dynamic(token):
                guard.check_one(os.path.join(guard.cwd, os.path.expanduser(token)),
                                "this command, which it could not read and which names")
    guard.finish()


if __name__ == "__main__":
    guardlib.run(HOOK, body)
