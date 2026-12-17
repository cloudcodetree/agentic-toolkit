#!/usr/bin/env python3
"""git-guard: PreToolUse on Bash.

Refuses, in any git command found in the shell command:
- a force-push to a protected branch, or deleting one on the remote
- `--no-verify`, `commit -n` and `-c core.hooksPath=...`, which skip the project's own checks
- a commit that includes a secret-bearing file, a secret-shaped string or an oversized file
- opt-in: a commit on a protected branch, or a push to one

The command is read the way a shell reads it, so `git -C dir`, wrappers, `bash -c`,
`eval`, `$(...)` and heredocs fed to a shell are all checked. A commit is checked
against what it would hold: what is staged, what `-a` or a path argument adds, and
what a `git add` earlier in the same command line would stage.
Settings: `git_guard` and `protected_branches` in `.claude/quality-guardrails.json`.
"""
import fnmatch
import os
import re
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
import guardlib  # noqa: E402
import secretscan  # noqa: E402
import shellparse  # noqa: E402

HOOK = "git-guard"
SETTINGS = ".claude/quality-guardrails.json"
DIFF_LIMIT = 32 * 1024 * 1024       # bytes of diff read for the content scan
FILE_LIMIT = 1024 * 1024            # bytes of one new file read for the content scan
NEW_FILES_LIMIT = 2000              # new files read for the content scan
DIFF_SECONDS = 20                   # longest a diff for the content scan may take
PATHS_PER_CALL = 500

# Commands whose arguments are text, where the word `git` starts no command.
_TEXT_COMMANDS = frozenset(["echo", "printf", "grep", "egrep", "fgrep", "rg", "ag", "man", "cat"])
_VERIFY_SUBCOMMANDS = frozenset(["push", "merge", "pull", "rebase", "am", "cherry-pick", "revert"])
_GLOBAL_VALUES = frozenset(["--git-dir", "--work-tree", "--namespace", "--super-prefix", "--config-env",
                            "--attr-source", "--list-cmds"])
_PUSH_VALUES = frozenset(["--repo", "--push-option", "--receive-pack", "--exec"])
_COMMIT_VALUES = frozenset(["--message", "--file", "--reuse-message", "--reedit-message", "--fixup", "--squash",
                            "--author", "--date", "--template", "--cleanup", "--trailer", "--pathspec-from-file"])
_LOCATION_VARIABLES = ("GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE")
_FORCE_TEXT = re.compile(
    r"(?<![\w-])(?:--force(?:-with-lease)?(?![\w-])|-[A-Za-z]*f[A-Za-z]*(?![\w-]))|(?<![\w+])\+[\w/.-]+")


def abbreviates(word, option, shortest):
    """True when a long option is `option` or an abbreviation git accepts for it, at least `shortest` long."""
    key = word.split("=", 1)[0]
    return key == option or (len(key) >= len(shortest) and option.startswith(key))


def git_words(command, maybe_hidden):
    """The words after `git` when a simple command runs git, directly or behind a wrapper this guard does not know.

    With maybe_hidden, a command name held in a variable is read as git too (`g=git; $g push`).
    """
    argv = command.argv
    if not argv:
        return None
    if command.name == "git":
        return argv[1:]
    if command.name in _TEXT_COMMANDS:
        return None
    for index in range(1, len(argv) - 1):
        if shellparse.base(argv[index]) == "git":
            return argv[index + 1:]
    return argv[1:] if maybe_hidden and shellparse.is_dynamic(argv[0]) else None


def split_git(words):
    """Split the words after `git` into (-C folders, -c settings, location options, subcommand, arguments)."""
    folders, configs, location, i = [], [], [], 0
    while i < len(words):
        word = words[i]
        if word == "-C" and i + 1 < len(words):
            folders.append(words[i + 1])
            i += 2
        elif word == "-c" and i + 1 < len(words):
            configs.append(words[i + 1])
            i += 2
        elif word in _GLOBAL_VALUES and i + 1 < len(words):
            if word in ("--git-dir", "--work-tree"):
                location += [word, words[i + 1]]
            elif word == "--config-env":
                configs.append(words[i + 1])
            i += 2
        elif word.startswith("-"):
            if word.startswith("--git-dir=") or word.startswith("--work-tree="):
                location.append(word)
            elif word.startswith("--config-env="):
                configs.append(word.split("=", 1)[1])
            i += 1
        else:
            return folders, configs, location, word, words[i + 1:]
    return folders, configs, location, None, []


def read_push(args):
    push = {"force": False, "delete": False, "dry": False, "everything": False, "tags": False, "positional": []}
    i, options = 0, True
    while i < len(args):
        word = args[i]
        if options and word == "--":
            options = False
        elif options and word.startswith("--"):
            key = word.split("=", 1)[0]
            if key == "--force" or abbreviates(word, "--force-with-lease", "--force-w"):
                push["force"] = True
            elif abbreviates(word, "--mirror", "--m"):
                push["force"] = push["everything"] = True
            elif abbreviates(word, "--all", "--al") or abbreviates(word, "--branches", "--b"):
                push["everything"] = True
            elif key == "--tags":
                push["tags"] = True
            elif abbreviates(word, "--delete", "--de"):
                push["delete"] = True
            elif key == "--dry-run":
                push["dry"] = True
            elif key in _PUSH_VALUES and "=" not in word:
                i += 1
        elif options and word.startswith("-") and len(word) > 1:
            if word == "-o":
                i += 1
            elif word[1] != "o":
                push["force"] = push["force"] or "f" in word
                push["delete"] = push["delete"] or "d" in word
                push["dry"] = push["dry"] or "n" in word
        else:
            push["positional"].append(word)
        i += 1
    return push


def read_commit(args):
    commit = {"no_verify": False, "all": False, "dry": False, "paths": []}
    i, options = 0, True
    while i < len(args):
        word = args[i]
        if options and word == "--":
            options = False
        elif options and word.startswith("--"):
            key = word.split("=", 1)[0]
            if abbreviates(word, "--no-verify", "--no-veri"):
                commit["no_verify"] = True
            elif key in ("--all", "--pathspec-from-file"):
                commit["all"] = True    # a path list in a file cannot be read here, so check every tracked change
            elif key == "--dry-run":
                commit["dry"] = True
            if key in _COMMIT_VALUES and "=" not in word:
                i += 1
        elif options and word.startswith("-") and len(word) > 1:
            for position, letter in enumerate(word[1:], 1):
                if letter in "mFCct":       # takes a value: the rest of this word, or the next word
                    if position == len(word) - 1:
                        i += 1
                    break
                if letter in "uS":          # takes an optional value written against it
                    break
                if letter == "n":
                    commit["no_verify"] = True
                elif letter == "a":
                    commit["all"] = True
        else:
            commit["paths"].append(word)
        i += 1
    return commit


def read_add(args):
    add = {"all": False, "update": False, "force": False, "dry": False, "paths": []}
    options = True
    for word in args:
        if options and word == "--":
            options = False
        elif options and word.startswith("--"):
            key = word.split("=", 1)[0]
            if key in ("--all", "--no-ignore-removal", "--pathspec-from-file"):
                add["all"] = True
            elif key == "--update":
                add["update"] = True
            elif key == "--force":
                add["force"] = True
            elif key == "--dry-run":
                add["dry"] = True
        elif options and word.startswith("-") and len(word) > 1:
            add["all"] = add["all"] or "A" in word
            add["update"] = add["update"] or "u" in word
            add["force"] = add["force"] or "f" in word
            add["dry"] = add["dry"] or "n" in word
        else:
            add["paths"].append(word)
    return add


def added_lines(diff):
    """Map each file in a unified diff to its added lines: {path: [(line number, text)]}."""
    files, path, number = {}, None, 0
    for line in diff.split("\n"):
        if line.startswith("+++ "):
            name = line[4:].strip().strip('"')
            path = None if name == "/dev/null" else (name[2:] if name.startswith("b/") else name)
        elif line.startswith("@@"):
            match = re.match(r"@@ -\d+(?:,\d+)? \+(\d+)", line)
            number = int(match.group(1)) if match else 0
        elif line.startswith("+") and path is not None:
            files.setdefault(path, []).append((number, line[1:]))
            number += 1
        elif line.startswith(" "):
            number += 1
    return files


class Repo(object):
    """Read-only questions to the repository a git command runs in."""

    def __init__(self, folder, location, env):
        self.folder, self.location, self.env = folder, location, env
        self._top = False

    def ask(self, args, **options):
        return guardlib.git(self.location + list(args), self.folder, env=self.env, **options)

    def names(self, args):
        out = self.ask(args)
        return None if out is None else [name for name in out.split("\0") if name]

    def top(self):
        if self._top is False:
            out = self.ask(["rev-parse", "--show-toplevel"])
            self._top = os.path.realpath(out.strip()) if out and out.strip() else None
        return self._top

    def branch(self):
        out = self.ask(["symbolic-ref", "--quiet", "--short", "HEAD"])
        return out.strip() if out and out.strip() else None

    def unborn(self):
        return self.ask(["rev-parse", "--verify", "--quiet", "HEAD"]) is None

    def upstream(self, branch):
        out = self.ask(["config", "--get", "branch.%s.merge" % branch])
        name = out.strip() if out else ""
        return name[len("refs/heads/"):] if name.startswith("refs/heads/") else None

    def would_add(self, add):
        """What a `git add` would stage: (new files, changed tracked files), paths from the top level."""
        if add["dry"]:
            return [], []
        specs = [":/" if shellparse.is_dynamic(path) else path for path in add["paths"]]
        if not specs:
            if not (add["all"] or add["update"]):
                return [], []
            specs = [":/"]
        listing = ["ls-files", "-z", "--full-name"]
        changed = self.names(listing + ["--modified", "--"] + specs) or []
        new = []
        if not add["update"]:
            ignored = [] if add["force"] else ["--exclude-standard"]
            new = self.names(listing + ["--others"] + ignored + ["--"] + specs) or []
        return new, changed


class Guard(object):
    def __init__(self, event, settings):
        self.rules = settings["git_guard"]
        self.secrets = settings["secrets_guard"]
        self.protected = settings["protected_branches"]
        self.cwd = guardlib.session_dir(event)
        self.adds = []      # `git add` calls seen earlier in the same command line: (repo, what it asked for)
        self.extra, problems = secretscan.compile_extra(self.secrets["extra_patterns"])
        for problem in problems:
            guardlib.warn(HOOK, problem)

    def is_protected(self, branch):
        return any(fnmatch.fnmatchcase(branch, pattern) for pattern in self.protected)

    def check(self, text):
        parsed = shellparse.parse(text)
        if parsed.unreadable:
            guardlib.deny(
                "git-guard blocked this command: %s, so the guard cannot read whether it runs git. Run the "
                "inner command directly, and pass long text in a file instead of on the command line."
                % parsed.unreadable)
        # A variable can stand for git only when the command line spells git somewhere, quotes aside.
        maybe_hidden = "git" in re.sub(r"[\\'\"]", "", text).lower()
        for command in parsed.commands:
            words = git_words(command, maybe_hidden)
            if words is not None:
                self.check_git(command, words)
        for kind, code in parsed.opaque:
            self.check_text("inline %s code" % kind, code)
        for chunk in parsed.unparsed:
            self.check_text("a part with unbalanced quotes", chunk)

    def check_git(self, command, words):
        folders, configs, location, sub, args = split_git(words)
        if sub is None:
            return
        folder, _ = shellparse.resolve_dir(self.cwd, command.dirs)
        for step in folders:
            if not shellparse.is_dynamic(step):
                folder = os.path.normpath(os.path.join(folder, os.path.expanduser(step)))
        env = {}
        for item in command.assignments:
            name, _, value = item.partition("=")
            if name.rstrip("+") in _LOCATION_VARIABLES and not shellparse.is_dynamic(value):
                env[name.rstrip("+")] = value
        repo = Repo(folder, location, env)

        if self.rules["block_no_verify"]:
            in_environment = any(
                item.upper().startswith("GIT_CONFIG_") and "core.hookspath" in item.lower()
                for item in command.assignments)
            if in_environment or any(item.lower().startswith("core.hookspath") for item in configs):
                guardlib.deny(
                    "git-guard blocked `git %s` with core.hooksPath set for this one command: pointing git at "
                    "another hooks folder skips this project's own commit and push checks. Run the command "
                    "without that setting and fix what the checks report. If a check is wrong, tell the user "
                    "which one and stop." % sub)
            skipped = False
            if sub == "commit":
                skipped = read_commit(args)["no_verify"]
            elif sub in _VERIFY_SUBCOMMANDS:
                cut = args.index("--") if "--" in args else len(args)
                skipped = any(abbreviates(word, "--no-verify", "--no-veri") for word in args[:cut])
            if skipped:
                guardlib.deny(
                    "git-guard blocked `git %s` with --no-verify (or -n): the flag skips this project's own "
                    "checks, such as formatting, tests and secret scans. Run the command without it and fix "
                    "what the checks report. If a check is wrong, tell the user which one and stop." % sub)
        if sub in ("add", "stage"):
            self.adds.append((repo, read_add(args)))
        elif sub == "push":
            self.check_push(repo, command, args)
        elif sub == "commit":
            self.check_commit(repo, args)

    # ---- push ----

    def check_push(self, repo, command, args):
        force_rule = self.rules["block_force_push"]
        branch_rule = self.rules["block_commits_on_protected"]
        push = read_push(args)
        if push["dry"] or not (force_rule or branch_rule):
            return
        if push["everything"] and push["force"] and force_rule:
            guardlib.deny(
                "git-guard blocked a force-push of every branch (--all, --branches or --mirror with force): it "
                "would overwrite the protected branches (%s) too. Force-push one named work branch instead, for "
                "example: git push --force-with-lease origin my-branch." % ", ".join(self.protected))
        refspecs = push["positional"][1:]
        targets = []    # (branch name or None when unreadable, forced, deleted)
        for spec in refspecs:
            forced = push["force"] or spec.startswith("+")
            name = spec[1:] if spec.startswith("+") else spec
            deleted = push["delete"]
            if shellparse.is_dynamic(name):
                targets.append((None, forced, deleted))
                continue
            if ":" in name:
                source, name = name.split(":", 1)
                deleted = deleted or source == ""
            if name.startswith("refs/heads/"):
                name = name[len("refs/heads/"):]
            elif name.startswith("refs/"):
                continue        # a tag or another kind of ref, not a branch
            if name in ("HEAD", "@"):
                name = repo.branch()
            elif any(char in name for char in "*?[{"):
                name = None     # a pattern or a brace list: it may name a protected branch
            targets.append((name, forced, deleted))
        if not refspecs and not push["everything"] and not push["tags"]:
            current = repo.branch()
            if current:
                targets.append((current, push["force"], False))
                upstream = repo.upstream(current)
                if upstream and upstream != current:
                    targets.append((upstream, push["force"], False))
        if command.dynamic_tail:
            targets.append((None, push["force"], push["delete"]))

        for name, forced, deleted in targets:
            if name is None:
                if (forced or deleted) and force_rule:
                    guardlib.deny(
                        "git-guard blocked a force-push or branch deletion whose target it cannot read: the "
                        "branch comes from a variable or from another command. Name the remote and the branch "
                        "in plain words, for example: git push --force-with-lease origin my-branch.")
                continue
            if not self.is_protected(name):
                continue
            if deleted and force_rule:
                guardlib.deny(
                    "git-guard blocked deleting the protected branch '%s' on the remote: other people and the "
                    "build depend on it. Delete only work branches. If this branch really must go, ask the "
                    "user to do it." % name)
            if forced and force_rule:
                guardlib.deny(
                    "git-guard blocked a force-push to the protected branch '%s': it rewrites history that other "
                    "people and the build depend on. Push to a work branch instead, or fix the mistake with a "
                    "new commit (git revert). If this push really must happen, ask the user to run it. "
                    "Protected branches are set in protected_branches in %s." % (name, SETTINGS))
            if branch_rule:
                guardlib.deny(
                    "git-guard blocked a push to the protected branch '%s': this project takes changes through "
                    "work branches. Push a work branch instead and open a pull request: "
                    "git push -u origin <work-branch>." % name)

    # ---- commit ----

    def check_commit(self, repo, args):
        commit = read_commit(args)
        if commit["dry"]:
            return
        if self.rules["block_commits_on_protected"]:
            branch = repo.branch()
            if branch and self.is_protected(branch) and not repo.unborn():
                guardlib.deny(
                    "git-guard blocked a commit on the protected branch '%s': this project takes changes "
                    "through work branches. Create one first, then commit there: git switch -c <name>." % branch)
        patterns = self.rules["secret_files"]
        megabytes = self.rules["max_file_mb"]
        scan = self.rules["scan_staged_content"]
        if not (patterns or megabytes or scan):
            return
        listing = ["diff", "--name-only", "-z", "--diff-filter=ACMR"]
        staged = repo.names(listing + ["--cached"])
        if staged is None:
            return      # not a repository, or git is missing: git itself will say so

        # What the commit would hold beyond the index: tracked changes that -a or a path argument
        # adds, and what a `git add` earlier in the same command line would stage.
        everything = commit["all"] or any(shellparse.is_dynamic(path) for path in commit["paths"])
        changed, new, named = [], [], []
        if everything:
            changed = repo.names(listing) or []
        elif commit["paths"]:
            changed = (repo.names(listing + ["HEAD", "--"] + commit["paths"])
                       or repo.names(listing + ["--"] + commit["paths"]) or [])
        for add_repo, add in self.adds:
            if add_repo.top() != repo.top():
                continue
            more_new, more_changed = add_repo.would_add(add)
            new += more_new
            changed += more_changed
            named += [path for path in add["paths"]
                      if not shellparse.is_dynamic(path) and not any(char in path for char in "*?[")]
        seen = set(staged)
        changed = [name for name in dict.fromkeys(changed) if name not in seen]
        seen.update(changed)
        new = [name for name in dict.fromkeys(new) if name not in seen]

        for name in staged + changed + new + named:
            pattern = guardlib.listed(name, patterns)
            if pattern:
                guardlib.deny(
                    "git-guard blocked this commit: it includes '%s', which matches the secret-bearing file "
                    "pattern '%s'. Such a file stays in git history for good once committed. Leave it out of "
                    "the commit (git restore --staged -- '%s' if it is staged), add it to .gitignore, and keep "
                    "real values in the environment or a secret manager. If this file is safe to commit, the "
                    "project can change git_guard.secret_files in %s." % (name, pattern, name, SETTINGS))
        if megabytes:
            self.check_sizes(repo, staged, changed + new, megabytes)
        if scan:
            self.check_content(repo, everything, changed, new)

    def check_sizes(self, repo, staged, unstaged, megabytes):
        limit = megabytes * 1024 * 1024
        sizes = {}
        simple = [name for name in staged if "\n" not in name]
        if simple:
            out = repo.ask(["cat-file", "--batch-check"], stdin="".join(":%s\n" % name for name in simple))
            for name, line in zip(simple, (out or "").split("\n")):
                parts = line.rsplit(" ", 2)
                if len(parts) == 3 and parts[1] == "blob" and parts[2].isdigit():
                    sizes[name] = int(parts[2])
        if repo.top():
            for name in unstaged:
                try:
                    sizes[name] = os.path.getsize(os.path.join(repo.top(), name))
                except OSError:
                    pass
        for name, size in sorted(sizes.items()):
            if size > limit:
                guardlib.deny(
                    "git-guard blocked this commit: '%s' is %.1f MB, over the %s MB limit. A large file makes "
                    "every clone slower for good. Leave it out of the commit (git restore --staged -- '%s' if "
                    "it is staged), then gitignore it or track it with a large-file extension. The limit is "
                    "git_guard.max_file_mb in %s." % (name, size / 1048576.0, megabytes, name, SETTINGS))

    def check_content(self, repo, everything, changed, new):
        base = ["-c", "core.quotepath=off", "diff", "--no-ext-diff", "--no-textconv", "--no-color", "-U0"]
        diffs = [("the staged changes", repo.ask(base + ["--cached"], timeout=DIFF_SECONDS, limit=DIFF_LIMIT))]
        if everything or len(changed) > PATHS_PER_CALL:
            diffs.append(("the unstaged changes", repo.ask(base, timeout=DIFF_SECONDS, limit=DIFF_LIMIT)))
        elif changed:
            tops = [":/" + name for name in changed]
            diffs.append(("the unstaged changes",
                          repo.ask(base + ["--"] + tops, timeout=DIFF_SECONDS, limit=DIFF_LIMIT)))
        for what, diff in diffs:
            if diff is None:
                guardlib.warn(HOOK, "the content scan of %s could not run (git failed or took over %d seconds), "
                                    "so they were not checked for secret-shaped strings. The commit was let "
                                    "through." % (what, DIFF_SECONDS))
                continue
            if isinstance(diff, guardlib.Truncated):
                guardlib.warn(HOOK, "the content scan read only the first %d bytes of %s. The rest was not checked "
                                    "for secret-shaped strings." % (DIFF_LIMIT, what))
            for path, lines in sorted(added_lines(diff).items()):
                self.scan(path, "\n".join(line for _, line in lines), [number for number, _ in lines])
        if not repo.top():
            return
        budget = DIFF_LIMIT
        read = 0
        for name in new[:NEW_FILES_LIMIT]:
            try:
                with open(os.path.join(repo.top(), name), "rb") as handle:
                    data = handle.read(FILE_LIMIT + 1)
            except OSError:
                continue        # not read, so the count below reports it
            budget -= min(len(data), FILE_LIMIT)
            if budget < 0:
                break
            read += 1
            if len(data) > FILE_LIMIT:
                data = data[:FILE_LIMIT]
                guardlib.warn(HOOK, "the content scan read only the first %d bytes of new file '%s'. The rest was "
                                    "not checked for secret-shaped strings." % (FILE_LIMIT, name))
            if b"\0" not in data[:8192]:
                self.scan(name, data.decode("utf-8", "replace"), None)
        if read < len(new):
            guardlib.warn(HOOK, "the content scan read %d of %d new files. The other %d were not checked for "
                                "secret-shaped strings." % (read, len(new), len(new) - read))

    def scan(self, path, text, numbers):
        """Refuse when the text a commit adds to a file holds a secret-shaped string."""
        if guardlib.glob_match(path, self.secrets["allow_paths"]):
            return
        hits = secretscan.find(text, self.secrets["generic_assignments"], self.extra, limit=1)
        if not hits:
            return
        label, index = hits[0]
        number = numbers[min(index, len(numbers)) - 1] if numbers else index
        guardlib.deny(
            "git-guard blocked this commit: '%s' adds a secret-shaped string (%s, line %d). Once committed it "
            "stays in git history for good. Remove it from the file, read the value from the environment "
            "instead, then stage and commit again. If it is a made-up test fixture, the project can list the "
            "path in secrets_guard.allow_paths in %s." % (path, label, number, SETTINGS))

    # ---- text this guard cannot read as a command ----

    def check_text(self, what, text):
        for line in text.split("\n"):
            if not re.search(r"\bgit\b", line):
                continue
            if self.rules["block_no_verify"] and "--no-verify" in line and re.search(r"\b(?:commit|push)\b", line):
                guardlib.deny(
                    "git-guard blocked this command: %s mentions a git commit or push with --no-verify, and the "
                    "guard cannot read it as a command. Run the git command directly, without --no-verify, so "
                    "it can be checked." % what)
            if self.rules["block_force_push"] and re.search(r"\bpush\b", line) and _FORCE_TEXT.search(line):
                for pattern in self.protected:
                    if re.search(r"(?<![\w/.-])%s(?![\w.-])" % re.escape(pattern), line):
                        guardlib.deny(
                            "git-guard blocked this command: %s mentions a force-push and the protected branch "
                            "'%s', and the guard cannot read it as a command. Run the git command directly so "
                            "it can be checked." % (what, pattern))


def body():
    event, settings, _ = guardlib.start(HOOK)
    if event.get("tool_name") != "Bash" or not settings["git_guard"]["enabled"]:
        return
    text = guardlib.tool_input(event).get("command")
    if isinstance(text, str):
        # No shortcut on the raw text: `g'i't push` runs git and holds no "git".
        Guard(event, settings).check(text)


if __name__ == "__main__":
    guardlib.run(HOOK, body)
