#!/usr/bin/env python3
"""PostToolUse hook for Write, Edit and MultiEdit.

When a file inside the posts folder changes, check that the post index and the
post files still agree. Exit 2 with a message when they do not. Fail open and
loud when the payload cannot be read.

Settings come from .claude/content-personal-website.json in the project. All keys are optional:

  postsDir          folder with the post files and the index   (default: content/posts)
  indexFile         index file name inside postsDir            (default: index.json)
  requiredFields    fields every index entry must have         (default: id, title, excerpt, date, tags)
  forbidFrontmatter true to block post files that start with a frontmatter fence (default: false)
  validateCommand   the project's own index check, as a list of arguments, run from the project
                    root in place of the built-in check; a non-zero exit blocks (default: none)

An entry's body file is its "filename" field, or <id>.md when the field is absent.

The settings file comes with the repo, so validateCommand runs only while the
user's trust record holds its hash for this project. The hash covers the arguments,
every project file they name and, in a git work tree, every tracked file except
posts and images in postsDir and the one post index, so an edited script or a
pulled change to a module it loads needs trusting again. An indexFile named like
executable config (package.json and the like), or not a regular .json file, is
refused. Git is asked for the index
only, so no filter in the repo's git config runs. When git is missing or fails
there, or postsDir is the project root, outside it or a file, nothing is trusted. A command
with a character outside printable ASCII is never trusted. Otherwise the hook
prints one line naming site-trust and lets the edit through.

Trust record: ~/.claude/content-personal-website.trust.json
  { "<real project path>": { "validateCommand": "<sha256 of the canonical form below>" } }
"""
import hashlib
import json
import os
import re
import stat
import subprocess
import sys
import time

DEFAULTS = {
    'postsDir': 'content/posts',
    'indexFile': 'index.json',
    'requiredFields': ['id', 'title', 'excerpt', 'date', 'tags'],
    'forbidFrontmatter': False,
    'validateCommand': None,
}
CHECKS = {
    'postsDir': (lambda v: isinstance(v, str) and v.strip() != '', 'a folder name'),
    'indexFile': (lambda v: isinstance(v, str) and v.strip() != '', 'a file name'),
    'requiredFields': (lambda v: isinstance(v, list) and all(isinstance(f, str) for f in v), 'a list of field names'),
    'forbidFrontmatter': (lambda v: isinstance(v, bool), 'true or false'),
}
COMMAND_TIMEOUT = 120
GIT_TIMEOUT = 8
DATA_EXTENSIONS = ['.md', '.mdx', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg']
CONFIG_NAMES = ['package.json', 'package-lock.json', 'npm-shrinkwrap.json', 'composer.json', 'deno.json', 'vercel.json',
                'now.json', 'netlify.json', 'firebase.json', 'wrangler.json', 'lerna.json', 'nx.json', 'turbo.json',
                'angular.json', 'project.json', 'app.json']
CONFIG_PATTERNS = [re.compile(r'^(ts|js)config.*\.json$'), re.compile(r'\.config\.json$'), re.compile(r'^\..*rc\.json$')]
GIT = ['git', '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', '--no-optional-locks']


def warn(message):
    sys.stderr.write(f'content hook: {message}\n')


def load_settings(project):
    settings = dict(DEFAULTS)
    path = os.path.join(project, '.claude', 'content-personal-website.json')
    if not os.path.exists(path):
        return settings
    try:
        with open(path, encoding='utf-8') as handle:
            data = json.load(handle)
    except (OSError, ValueError) as error:
        warn(f'cannot read .claude/content-personal-website.json ({error}), using defaults')
        return settings
    if not isinstance(data, dict):
        warn('.claude/content-personal-website.json is not an object, using defaults')
        return settings
    for key, value in data.items():
        check = CHECKS.get(key)
        if check and not check[0](value):
            warn(f'{key} must be {check[1]}, using the default')
            continue
        settings[key] = value
    return settings


# Canonical form. bin/lib/trust.mjs (site-trust) builds the same bytes; change both together.
#   Only a command whose every argument is printable ASCII (0x20 to 0x7E) can be trusted.
#   The hash is the sha256 hex of compact JSON [argv, files, tree], with every character outside 0x20
#   to 0x7E written as a lowercase \uXXXX escape (UTF-16 units; JSON's own short escapes such as \n stay).
#   files lists, in argv order, each argument that names an existing regular file. An argument is
#   resolved as given when absolute, else as <real project path>/<arg>, with symlinks resolved by the OS:
#     [i, "in", "<path relative to the real project path, / separated>", "<sha256 hex of its bytes>"]
#       when its real path is inside the project;
#     [i, "out", "<real path>"]
#       when its real path is outside the project, whether the argument is absolute or relative. Bound
#       by path only, since files outside the project are not repo-controlled, but a symlink in the
#       project that the repo points somewhere else changes the real path.
#   excludes is [postsDir] (default content/posts), the folder the hook validates. A value that is not
#     a printable ASCII string, is blank or starts with -, takes the default. Otherwise spaces round it
#     are cut and empty and . segments dropped. Nothing is trusted when the value starts with / or has
#     a .. segment, when nothing is left (the project root), when the path, with every symlink in it
#     resolved, is the real project path or outside it, or when it exists and is not a folder.
#   index is "<postsDir>/<indexFile>" (default index.json), the one post index left out. indexFile
#     takes the default and is cut the same way as postsDir. Nothing is trusted when it starts with /,
#     has a .. segment or is left empty; when its last segment's extension (as below) is not .json;
#     when that segment, lowercased, names executable config: package.json, package-lock.json,
#     npm-shrinkwrap.json, composer.json, deno.json, vercel.json, now.json, netlify.json,
#     firebase.json, wrangler.json, lerna.json, nx.json, turbo.json, angular.json, project.json,
#     app.json, (ts|js)config*.json, *.config.json or .*rc.json; when the path, with every symlink in
#     it resolved, is outside the project; or when it exists, read without following a symlink, and is
#     not a regular file.
#   tree is null when neither the real project path nor any folder above it holds a .git entry: then
#   only the named files are covered. Otherwise it is [excludes, data extensions, index, "<sha256 hex>"]:
#     data extensions is [".md", ".mdx", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"]. No config
#       format is one, so package.json and the like stay bound.
#     Run from the real project path, with no shell and every GIT_* variable removed from the
#     environment, one git call: `git -c core.fsmonitor=false -c core.hooksPath=/dev/null
#     --no-optional-locks ls-files -s -z -- .`. It reads the index only, so no filter runs. Each
#     NUL-separated record is "<mode> <object> <stage>\t<path>", the path relative to the project.
#     A record is a data file, and left out, when all hold: its path is under an exclude (the exclude
#     then "/") or is one; the part of its last segment from the last "." on, not at the start of the
#     segment, lowercased (ASCII), is a data extension; its mode is not 120000; and the path, read
#     without following a symlink, is not a symlink. The record whose path is index, whose mode is
#     100644 or 100755, and whose path, read without following a symlink, is a regular file or
#     missing, is left out too. Every other record is kept, in order.
#     The hex is the sha256 of, for each kept record: path NUL mode NUL state NUL, where state is
#     "file <sha256 hex of its bytes>", "link <link target>", "missing" or "other", read from the work
#     tree without following a symlink. When git is missing, fails or times out, nothing is trusted.


def printable(command):
    return all(all(0x20 <= ord(c) <= 0x7E for c in part) for part in command)


def file_sha256(path):
    digest = hashlib.sha256()
    with open(path, 'rb') as handle:
        for chunk in iter(lambda: handle.read(65536), b''):
            digest.update(chunk)
    return digest.hexdigest()


def command_files(root, command):
    """The files entry of the canonical form. Raises OSError when a project file cannot be read."""
    files = []
    for i, part in enumerate(command):
        full = os.path.join(root, part)
        if not os.path.isfile(full):
            continue
        real = os.path.realpath(full)
        if real.startswith(root + os.sep):
            files.append([i, 'in', real[len(root) + 1:].replace(os.sep, '/'), file_sha256(real)])
        else:
            files.append([i, 'out', real])
    return files


def excluded_posts(root, value):
    """The posts folder as the canonical form says, or None when it is the project root, outside the
    project, or an existing non-folder."""
    rel = DEFAULTS['postsDir']
    if isinstance(value, str) and printable([value]) and value.strip() and not value.strip().startswith('-'):
        v = value.strip()
        parts = [p for p in v.split('/') if p not in ('', '.')]
        if v.startswith('/') or '..' in parts or not parts:
            return None
        rel = '/'.join(parts)
    real = os.path.realpath(os.path.join(root, rel))
    if not real.startswith(root + os.sep):
        return None
    if os.path.exists(real) and not os.path.isdir(real):
        return None
    return rel


def ascii_lower(text):
    return ''.join(c.lower() if 'A' <= c <= 'Z' else c for c in text)


def excluded_index(root, posts, value):
    """The post index left out of the tree hash, as the canonical form says, or None when it is
    refused."""
    name = DEFAULTS['indexFile']
    if isinstance(value, str) and printable([value]) and value.strip() and not value.strip().startswith('-'):
        v = value.strip()
        parts = [p for p in v.split('/') if p not in ('', '.')]
        if v.startswith('/') or '..' in parts or not parts:
            return None
        name = '/'.join(parts)
    rel = posts + '/' + name
    base = ascii_lower(name[name.rfind('/') + 1:])
    dot = base.rfind('.')
    if dot <= 0 or base[dot:] != '.json':
        return None
    if base in CONFIG_NAMES or any(p.search(base) for p in CONFIG_PATTERNS):
        return None
    full = os.path.join(root, rel)
    if not os.path.realpath(full).startswith(root + os.sep):
        return None
    try:
        if not stat.S_ISREG(os.lstat(full).st_mode):
            return None
    except (FileNotFoundError, NotADirectoryError):
        pass
    return rel


def is_index(rel, mode, index, full):
    """True when a tracked record is the post index: a regular file, in the index and on disk."""
    if index is None or rel != index or mode not in (b'100644', b'100755'):
        return False
    try:
        return stat.S_ISREG(os.lstat(full).st_mode)
    except OSError:
        return True


def is_data(rel, mode, skip, full):
    """True when a tracked path is a data file under an excluded path, as the canonical form says."""
    if mode == b'120000':
        return False
    if not any(rel == p or rel.startswith(p + b'/') for p in skip):
        return False
    base = rel[rel.rfind(b'/') + 1:]
    dot = base.rfind(b'.')
    if dot <= 0 or base[dot:].lower().decode('latin-1') not in DATA_EXTENSIONS:
        return False
    try:
        return not stat.S_ISLNK(os.lstat(full).st_mode)
    except OSError:
        return True


def in_git_tree(root):
    folder = root
    while True:
        if os.path.lexists(os.path.join(folder, '.git')):
            return True
        parent = os.path.dirname(folder)
        if parent == folder:
            return False
        folder = parent


def git(root, args, deadline):
    left = deadline - time.monotonic()
    if left <= 0:
        raise OSError('git timed out')
    env = {k: v for k, v in os.environ.items() if not k.startswith('GIT_')}
    try:
        result = subprocess.run(GIT + args, cwd=root, env=env, stdin=subprocess.DEVNULL,
                                capture_output=True, timeout=left)
    except subprocess.TimeoutExpired:
        raise OSError('git timed out')
    if result.returncode != 0:
        raise OSError(f'git exited {result.returncode}')
    return result.stdout


def file_state(path):
    try:
        st = os.lstat(path)
    except (FileNotFoundError, NotADirectoryError):
        return b'missing'
    if stat.S_ISLNK(st.st_mode):
        return b'link ' + os.readlink(path)
    if stat.S_ISREG(st.st_mode):
        return b'file ' + file_sha256(path).encode('ascii')
    return b'other'


def tree_state(root, skip, index, timeout):
    """The tree entry of the canonical form. Raises OSError when git is missing or fails."""
    if not in_git_tree(root):
        return None
    listed = git(root, ['ls-files', '-s', '-z', '--', '.'], time.monotonic() + timeout)
    skip_bytes = [p.encode('ascii') for p in skip]
    index_bytes = index.encode('ascii')
    digest = hashlib.sha256()
    base = os.fsencode(root) + os.fsencode(os.sep)
    for record in listed.split(b'\0'):
        if not record:
            continue
        tab = record.find(b'\t')
        if tab == -1:
            raise OSError('git printed an index line with no path')
        mode, rel = record[:record.find(b' ')], record[tab + 1:]
        if is_data(rel, mode, skip_bytes, base + rel) or is_index(rel, mode, index_bytes, base + rel):
            continue
        digest.update(rel + b'\0' + mode + b'\0' + file_state(base + rel) + b'\0')
    return [list(skip), DATA_EXTENSIONS, index, digest.hexdigest()]


def command_hash(project, command, skip, index):
    root = os.path.realpath(project)
    tree = tree_state(root, skip, index, GIT_TIMEOUT)
    text = json.dumps([command, command_files(root, command), tree], separators=(',', ':'), ensure_ascii=True)
    return hashlib.sha256(text.replace('\x7f', '\\u007f').encode('ascii')).hexdigest()


def trusted(project, setting, command, posts_dir, index_file):
    """True only when the user's trust record, read without following a symlink, holds this command,
    the project files it names and, in a git work tree, the tracked files, and every argument is
    printable ASCII. False when git is missing or fails in a git work tree, when postsDir is the
    project root, outside it, or an existing non-folder, or when the post index is refused."""
    if not printable(command):
        return False
    path = os.path.join(os.path.expanduser('~'), '.claude', 'content-personal-website.trust.json')
    try:
        root = os.path.realpath(project)
        posts = excluded_posts(root, posts_dir)
        index = excluded_index(root, posts, index_file) if posts is not None else None
        if index is None:
            return False
        skip = [posts]
        fd = os.open(path, os.O_RDONLY | getattr(os, 'O_NOFOLLOW', 0))
        with os.fdopen(fd, encoding='utf-8') as handle:
            data = json.load(handle)
        entry = data.get(os.path.realpath(project)) if isinstance(data, dict) else None
        if not isinstance(entry, dict) or not isinstance(entry.get(setting), str):
            return False
        return entry[setting] == command_hash(project, command, skip, index)
    except (OSError, ValueError):
        return False


def inside(folder, path):
    folder = os.path.realpath(folder)
    path = os.path.realpath(path)
    return path == folder or path.startswith(folder + os.sep)


def check_index(posts_dir, index_path, settings):
    problems = []
    try:
        with open(index_path, encoding='utf-8') as handle:
            data = json.load(handle)
    except ValueError as error:
        return [f'{settings["indexFile"]} is not valid JSON: {error}']
    entries = data.get('posts') if isinstance(data, dict) else data
    if not isinstance(entries, list):
        return [f'{settings["indexFile"]} must be a list of posts, or an object with a "posts" list']

    seen = set()
    for position, entry in enumerate(entries, 1):
        if not isinstance(entry, dict):
            problems.append(f'entry {position} is not an object')
            continue
        label = entry.get('id') or f'entry {position}'
        for field in settings['requiredFields']:
            value = entry.get(field)
            if value in (None, '', []):
                problems.append(f'{label}: missing "{field}"')
        post_id = entry.get('id')
        if post_id in seen:
            problems.append(f'{label}: duplicate id')
        seen.add(post_id)
        filename = entry.get('filename') or (f'{post_id}.md' if post_id else None)
        if not filename:
            continue
        full = os.path.join(posts_dir, filename)
        if not os.path.isfile(full):
            problems.append(f'{label}: file "{filename}" does not exist in the posts folder')
            continue
        if post_id and os.path.splitext(filename)[0] != post_id:
            problems.append(f'{label}: id does not match the file name "{filename}"')
        if settings['forbidFrontmatter']:
            with open(full, encoding='utf-8') as handle:
                if re.match(r'^---\s*$', handle.readline()):
                    problems.append(f'{label}: file "{filename}" starts with frontmatter, which would render as text')
    return problems


def run_command(project, command, posts_dir, index_file):
    """Run the project's own check. Return a list of problems, or None to let the call through."""
    if (not isinstance(command, list) or not command
            or not all(isinstance(part, str) and part for part in command)
            or command[0].startswith('-')):
        warn('validateCommand must be a list of arguments, skipping the post index check')
        return None
    if not trusted(project, 'validateCommand', command, posts_dir, index_file):
        warn('validateCommand is not trusted for this project, so it did not run; review and trust it with site-trust')
        return None
    try:
        result = subprocess.run(command, cwd=project, capture_output=True, text=True, timeout=COMMAND_TIMEOUT)
    except (OSError, subprocess.TimeoutExpired) as error:
        sys.stderr.write(f'content hook: could not run validateCommand ({error}), skipping the post index check\n')
        return None
    if result.returncode == 0:
        return []
    lines = [line for line in (result.stderr + result.stdout).splitlines() if line.strip()]
    return lines[-10:] or [f'{command[0]} exited with {result.returncode}']


def main():
    try:
        payload = json.load(sys.stdin)
    except ValueError:
        warn('could not read the tool call, skipping the post index check')
        return 0
    try:
        return check(payload)
    except Exception as error:  # fail open: a hook bug must never block the edit
        warn(f'unexpected error ({error}), skipping the post index check')
        return 0


def check(payload):
    if not isinstance(payload, dict):
        return 0
    tool_input = payload.get('tool_input') if isinstance(payload.get('tool_input'), dict) else {}
    edited = tool_input.get('file_path') or tool_input.get('path') or ''
    if not isinstance(edited, str) or not edited:
        return 0

    project = os.environ.get('CLAUDE_PROJECT_DIR') or payload.get('cwd') or os.getcwd()
    settings = load_settings(project)
    posts_dir = os.path.join(project, settings['postsDir'])
    edited_full = edited if os.path.isabs(edited) else os.path.join(project, edited)
    if not inside(posts_dir, edited_full):
        return 0

    if settings['validateCommand'] is not None:
        problems = run_command(project, settings['validateCommand'], settings['postsDir'], settings['indexFile'])
        if not problems:
            return 0
        sys.stderr.write(
            f'Blocked: the project\'s post check failed after an edit in {settings["postsDir"]}.\n'
            'A broken index breaks the blog. Fix these, or publish through the project\'s publish command:\n'
        )
        for problem in problems:
            sys.stderr.write(f'  {problem}\n')
        return 2

    index_path = os.path.join(posts_dir, settings['indexFile'])
    if not os.path.isfile(index_path):
        return 0

    problems = check_index(posts_dir, index_path, settings)
    if not problems:
        return 0
    sys.stderr.write(
        f'Blocked: the post index and the post files in {settings["postsDir"]} disagree.\n'
        'The index is the source of truth for the site, so a broken entry breaks the blog.\n'
        'Fix these, or publish with site-publish instead of editing the index by hand:\n'
    )
    for problem in problems[:10]:
        sys.stderr.write(f'  - {problem}\n')
    return 2


if __name__ == '__main__':
    sys.exit(main())
