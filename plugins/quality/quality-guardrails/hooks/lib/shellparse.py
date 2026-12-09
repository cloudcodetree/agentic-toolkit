"""Read a shell command the way a shell would.

parse(text) splits a command line into simple commands outside quotes, splits
each into words and unquotes them with shlex, drops leading assignments and
wrapper commands, and looks inside `sh -c` strings, `eval`, `$(...)`, backticks,
process substitution, `find -exec`, text piped into a shell and heredocs fed to
a shell. Every simple command found at any depth lands in Parsed.commands, so a
caller checks them all.

It does not expand variables, globs or aliases. A word that depends on one holds
DYNAMIC or a `$`. Each caller decides what an unreadable word means for its rule.

Run this file with a command on stdin to see how it is read (JSON on stdout).
"""
import json
import os
import re
import shlex
import sys

MAX_DEPTH = 6
DYNAMIC = "__GUARD_DYNAMIC__"

# shlex reads one character at a time, so its work is bounded. A quoted piece longer than
# LONG_PIECE is unquoted by hand (it is one literal). More than SHLEX_BUDGET characters of
# quoted words in one command line is refused as unreadable.
LONG_PIECE = 2048
SHLEX_BUDGET = 256 * 1024
_LITERAL = "__GUARD_LITERAL_%d__"
_LITERAL_FIND = re.compile(r"__GUARD_LITERAL_(\d+)__")

SHELLS = frozenset(["sh", "bash", "zsh", "dash", "ksh", "ash"])
# Interpreter name, then the option letters that take inline code.
INTERPRETERS = {
    "python": "c", "node": "ep", "nodejs": "ep", "deno": "ep", "bun": "ep",
    "ruby": "e", "perl": "eE", "php": "r", "osascript": "e",
}
_INLINE_LONG = frozenset(["--eval", "--print"])

_RESERVED = frozenset(["{", "}", "!", "if", "then", "else", "elif", "fi", "do", "done",
                       "while", "until", "time", "coproc", "esac"])
_HEADERS = frozenset(["for", "select", "case"])
_ASSIGN = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*\+?=")

# Wrapper commands: options that take a value, positional words to skip, whether NAME=value words may follow.
_WRAPPERS = {
    "sudo": (frozenset(["-u", "-g", "-p", "-h", "-C", "-D", "-R", "-T", "-U", "-r", "-t", "--user", "--group",
                        "--prompt", "--host", "--chdir", "--chroot", "--role", "--type", "--other-user"]), 0, True),
    "doas": (frozenset(["-u", "-C"]), 0, False),
    "env": (frozenset(["-u", "--unset", "-C", "--chdir"]), 0, True),
    "command": (frozenset(), 0, False),
    "builtin": (frozenset(), 0, False),
    "exec": (frozenset(["-a"]), 0, False),
    "nohup": (frozenset(), 0, False),
    "nice": (frozenset(["-n", "--adjustment"]), 0, False),
    "ionice": (frozenset(["-c", "-n", "-p", "--class", "--classdata"]), 0, False),
    "time": (frozenset(["-o", "-f", "--output", "--format"]), 0, False),
    "timeout": (frozenset(["-s", "--signal", "-k", "--kill-after"]), 1, False),
    "gtimeout": (frozenset(["-s", "--signal", "-k", "--kill-after"]), 1, False),
    "stdbuf": (frozenset(["-i", "-o", "-e", "--input", "--output", "--error"]), 0, False),
    "setsid": (frozenset(), 0, False),
    "caffeinate": (frozenset(["-t", "-w"]), 0, False),
    "chronic": (frozenset(), 0, False),
    "unbuffer": (frozenset(), 0, False),
    "noglob": (frozenset(), 0, False),
    "xargs": (frozenset(["-I", "-n", "-P", "-L", "-d", "-E", "-s", "-a", "-R", "-S", "-J", "--max-args",
                         "--max-procs", "--max-lines", "--delimiter", "--arg-file", "--max-chars"]), 0, False),
}

_GAP = " "      # the piece that stands for unquoted white space between two words
_PLAIN = re.compile(r"[^\\'\"$`<>#\n;&|()\s]+")
_WORD = re.compile(r"[^\\'\"$`<>\n;&|()\s]+")
_QUOTING = re.compile(r"[\\'\"]")
_IN_QUOTES = re.compile(r"[^\\\"`$]+")
_SUBSTITUTION = re.compile(r"\\|`|\$\((?!\()")
_ESCAPE = re.compile(r"x([0-9A-Fa-f]{1,2})|u([0-9A-Fa-f]{1,4})|U([0-9A-Fa-f]{1,8})|([0-7]{1,3})")
_ANSI = {"n": "\n", "t": "\t", "r": "\r", "\\": "\\", "'": "'", '"': '"', "a": "\a", "b": "\b",
         "e": "\x1b", "E": "\x1b", "f": "\f", "v": "\v", "?": "?"}


def is_dynamic(word):
    """True when a word depends on a variable or on another command's output."""
    return DYNAMIC in word or "$" in word or "`" in word


def base(word):
    """Command name without its folder, lower case, so `/usr/bin/GIT` reads as `git`."""
    return os.path.basename(word).lower()


def interpreter(name):
    """Interpreter family for a command name, `python3.12` reads as `python`. None when it is not one."""
    family = re.sub(r"[0-9.]+$", "", name)
    return family if family in INTERPRETERS else None


def resolve_dir(start, dirs):
    """Directory a command runs in, and whether every `cd` before it could be read."""
    path, known = start, True
    for step in dirs:
        if step is None:
            known = False
            continue
        path = os.path.normpath(os.path.join(path, os.path.expanduser(step)))
    return path, known


class Command(object):
    """One simple command: its words after assignments and wrappers are dropped."""

    def __init__(self, argv, assignments, redirects, dirs, depth, tail):
        self.argv = argv
        self.assignments = assignments
        self.redirects = redirects      # (operator, target), operator is one of > >> < <<<
        self.dirs = dirs                # `cd` targets in effect, None where one could not be read
        self.depth = depth
        self.dynamic_tail = tail        # more words arrive at run time (xargs)
        self.heredocs = []
        self.feeds_shell = False        # its output is piped into a shell

    @property
    def name(self):
        return base(self.argv[0]) if self.argv else ""

    def as_dict(self):
        return {"argv": self.argv, "assignments": self.assignments, "redirects": self.redirects,
                "dirs": self.dirs, "depth": self.depth, "dynamic_tail": self.dynamic_tail,
                "heredocs": self.heredocs}


class Parsed(object):
    def __init__(self):
        self.commands = []
        self.opaque = []        # (interpreter, code): inline code this reader cannot follow
        self.unparsed = []      # text that could not be split into words
        self.too_deep = False   # nesting passed MAX_DEPTH
        self.too_long = False   # more quoted text than SHLEX_BUDGET

    @property
    def unreadable(self):
        """Why the whole command line could not be read, in words for a block message. None when it could."""
        if self.too_deep:
            return "it nests shells more than %d levels deep" % MAX_DEPTH
        if self.too_long:
            return "it holds more quoted words than the guard reads in one go"
        return None

    def as_dict(self):
        return {"commands": [command.as_dict() for command in self.commands], "opaque": self.opaque,
                "unparsed": self.unparsed, "too_deep": self.too_deep, "too_long": self.too_long}


def _ansi_c(inner):
    out, i = [], 0
    while i < len(inner):
        char = inner[i]
        if char != "\\" or i + 1 >= len(inner):
            out.append(char)
            i += 1
            continue
        nxt = inner[i + 1]
        if nxt in _ANSI:
            out.append(_ANSI[nxt])
            i += 2
            continue
        match = _ESCAPE.match(inner, i + 1)
        if match:
            digits = match.group(1) or match.group(2) or match.group(3)
            try:
                out.append(chr(int(digits, 16) if digits else int(match.group(4), 8)))
            except (ValueError, OverflowError):
                pass
            i = match.end()
            continue
        out.append(char + nxt)
        i += 2
    return "".join(out)


def _match_brace(src, i):
    """Index after the `}` that closes the `{` at i."""
    depth, n = 0, len(src)
    while i < n:
        char = src[i]
        if char == "\\":
            i += 2
            continue
        if char in "'\"":
            end = src.find(char, i + 1)
            i = n if end < 0 else end + 1
            continue
        if char == "{":
            depth += 1
        elif char == "}":
            depth -= 1
            if depth == 0:
                return i + 1
        i += 1
    return n


def _raw_word(src, i):
    """A heredoc delimiter as written, quotes included."""
    n = len(src)
    while i < n and src[i] in " \t":
        i += 1
    j = i
    while j < n and src[j] not in " \t\n;&|()<>":
        if src[j] == "\\":
            j += 2
            continue
        if src[j] in "'\"":
            end = src.find(src[j], j + 1)
            j = n if end < 0 else end + 1
            continue
        j += 1
    return src[i:j], min(j, n)


def _skip_wrapper(name, rest, assignments):
    """Words left after a wrapper and its options, or None when the wrapper runs nothing."""
    values, positionals, assigns = _WRAPPERS[name]
    i = 0
    while i < len(rest):
        word = rest[i]
        if word == "--":
            i += 1
            break
        if word.startswith("-") and len(word) > 1:
            if name == "command" and set(word[1:]) & set("vV"):
                return None
            i += 2 if word in values else 1
            continue
        if assigns and _ASSIGN.match(word):
            assignments.append(word)
            i += 1
            continue
        break
    return rest[i + positionals:]


def _unwrap(words, assignments):
    """Drop wrapper commands. Variables a wrapper sets join the command's assignments."""
    tail = False
    for _ in range(16):
        if not words:
            break
        name = base(words[0])
        if name not in _WRAPPERS:
            break
        rest = _skip_wrapper(name, words[1:], assignments)
        if rest is None:
            break
        if name == "xargs":
            tail = True
        words = rest
    return words, tail


def _dash_c(args):
    """The command string a shell was given with -c, or None."""
    i = 0
    while i < len(args):
        word = args[i]
        if word == "--":
            return None
        if word in ("-o", "+o", "-O", "+O", "--rcfile", "--init-file"):
            i += 2
            continue
        if word.startswith("--") or word.startswith("+"):
            i += 1
            continue
        if word.startswith("-") and len(word) > 1:
            if "c" in word[1:]:
                return args[i + 1] if i + 1 < len(args) else None
            i += 1
            continue
        return None
    return None


def _reads_stdin(args):
    """True when a shell takes its commands from standard input."""
    i = 0
    while i < len(args):
        word = args[i]
        if word in ("-o", "+o", "-O", "+O", "--rcfile", "--init-file"):
            i += 2
            continue
        if word == "-" or word == "--":
            i += 1
            continue
        if word.startswith("-") or word.startswith("+"):
            if not word.startswith("--") and "c" in word[1:]:
                return False
            if not word.startswith("--") and "s" in word[1:]:
                return True
            i += 1
            continue
        return False
    return True


def _inline_code(family, args):
    """Code handed to an interpreter on its command line."""
    letters = INTERPRETERS[family]
    found = []
    for i, word in enumerate(args[:-1]):
        if word in _INLINE_LONG and family in ("node", "nodejs", "deno", "bun"):
            found.append(args[i + 1])
        elif re.match(r"^-[A-Za-z]+$", word) and word[-1] in letters:
            found.append(args[i + 1])
    return found


def _find_execs(args):
    """Commands a `find` runs through -exec, -execdir, -ok and -okdir."""
    found, i = [], 0
    while i < len(args):
        if args[i] in ("-exec", "-execdir", "-ok", "-okdir"):
            j = i + 1
            while j < len(args) and args[j] not in (";", "+"):
                j += 1
            if j > i + 1:
                found.append(args[i + 1:j])
            i = j
        i += 1
    return found


def _apply_cd(command, dirs):
    name = command.name
    if name in ("cd", "pushd"):
        args = [word for word in command.argv[1:] if word == "-" or not word.startswith("-")]
        if not args:
            dirs.append("~" if name == "cd" else None)
        elif args[0] == "-" or is_dynamic(args[0]):
            dirs.append(None)
        else:
            dirs.append(args[0])
    elif name == "popd" and dirs:
        dirs.pop()


class _Reader(object):
    def __init__(self, parsed):
        self.parsed = parsed
        self.literals = []      # long quoted pieces, kept out of shlex's way
        self.budget = SHLEX_BUDGET

    def read(self, text, depth, dirs):
        """Read text as a list of commands one level deeper."""
        if depth > MAX_DEPTH:
            self.parsed.too_deep = True
            return
        self._list(text, 0, None, depth, list(dirs))

    # ---- the command list ----

    def _list(self, src, i, closer, depth, dirs):
        """Read simple commands from src[i:] up to the closer. Returns the index after it."""
        if depth > MAX_DEPTH:
            self.parsed.too_deep = True
        n = len(src)
        state = {"buf": [], "redirects": [], "declared": [], "previous": None, "piped": False}
        waiting = []    # heredocs whose body is still ahead: [delimiter, strip tabs, quoted, command]
        groups = []     # directory lists saved at each open ( ... ) group

        def finish(term):
            pieces, redirects, declared = state["buf"], state["redirects"], state["declared"]
            state["buf"], state["redirects"], state["declared"] = [], [], []
            if not redirects and not declared and all(piece == _GAP or not piece for piece in pieces):
                if term != "|":
                    state["piped"] = False
                return
            command = self._from_words(self._words(pieces), redirects, depth, dirs)
            for item in declared:
                item.append(command)
                waiting.append(item)
            if state["piped"] and state["previous"] is not None:
                self._pipe(state["previous"], command, depth)
            state["previous"], state["piped"] = command, term == "|"
            if term in ("", ";", "&&", "||", "\n"):
                _apply_cd(command, dirs)

        while i < n:
            match = _PLAIN.match(src, i)
            if match:
                state["buf"].append(match.group(0))
                i = match.end()
                continue
            char = src[i]
            if char == "\n":
                finish("\n")
                i += 1
                if waiting:
                    i = self._heredocs(src, i, waiting, depth)
                    del waiting[:]
            elif char.isspace():
                state["buf"].append(_GAP)
                i += 1
            elif char == "#":
                if not state["buf"] or state["buf"][-1] == _GAP:
                    end = src.find("\n", i)
                    i = n if end < 0 else end
                else:
                    state["buf"].append(char)
                    i += 1
            elif char == ";":
                finish(";")
                i += 1
                while i < n and src[i] in ";&":
                    i += 1
            elif char == "&":
                if src.startswith("&&", i):
                    finish("&&")
                    i += 2
                elif src.startswith("&>", i):
                    i = self._redirect(src, i, state, depth, dirs)
                else:
                    finish("&")
                    i += 1
            elif char == "|":
                if src.startswith("||", i):
                    finish("||")
                    i += 2
                else:
                    finish("|")
                    i += 2 if src.startswith("|&", i) else 1
            elif char == "(":
                if src.startswith("((", i) and all(piece == _GAP for piece in state["buf"]):
                    end = src.find("))", i + 2)
                    i = n if end < 0 else end + 2
                else:
                    finish("(")
                    groups.append(list(dirs))
                    i += 1
            elif char == ")":
                finish(")")
                i += 1
                if groups:
                    dirs[:] = groups.pop()
                elif closer == ")":
                    return i
            elif char in "<>":
                i = self._redirect(src, i, state, depth, dirs)
            else:
                piece, i = self._piece(src, i, depth, dirs)
                state["buf"].append(piece)
        finish("")
        return n

    # ---- words ----

    def _words(self, pieces):
        """Group the pieces of a simple command into words at each gap, and unquote each word."""
        words, current = [], []
        for piece in pieces + [_GAP]:
            if piece != _GAP:
                current.append(piece)
            elif current:
                raw = "".join(current)
                if raw:     # a line continuation leaves an empty piece, which is no word
                    words.append(self._unquote(raw))
                current = []
        return words

    def _unquote(self, raw):
        """One word as the shell would pass it on: quotes and escapes resolved by shlex."""
        word = raw
        if _QUOTING.search(raw):
            self.budget -= len(raw)
            if self.budget < 0:
                self.parsed.too_long = True
            else:
                try:
                    lexer = shlex.shlex(raw, posix=True)
                    lexer.whitespace_split = True
                    lexer.commenters = ""
                    word = " ".join(lexer)
                except ValueError:
                    self.parsed.unparsed.append(raw)
        if self.literals and "__GUARD_LITERAL_" in word:
            word = _LITERAL_FIND.sub(self._literal, word)
        return word

    def _literal(self, match):
        index = int(match.group(1))
        return self.literals[index] if index < len(self.literals) else match.group(0)

    def _quoted(self, content, as_written):
        """A quoted piece for shlex. A long one is set aside whole and stands in as a plain marker."""
        if len(content) <= LONG_PIECE:
            return as_written
        self.literals.append(content)
        return _LITERAL % (len(self.literals) - 1)

    def _piece(self, src, i, depth, dirs):
        """One quoted, escaped or substituted piece of a word, as text shlex can unquote. Returns (text, next index)."""
        char, n = src[i], len(src)
        if char == "\\":
            if i + 1 >= n or src[i + 1] == "\n":
                return "", min(i + 2, n)
            return src[i:i + 2], i + 2
        if char == "'":
            end = src.find("'", i + 1)
            if end < 0:
                return self._quoted(src[i + 1:], shlex.quote(src[i + 1:])), n
            return self._quoted(src[i + 1:end], src[i:end + 1]), end + 1
        if char == '"':
            return self._dquote(src, i, depth, dirs)
        if char == "`":
            return self._backtick(src, i, depth, dirs)
        if char == "$":
            if src.startswith("$'", i):
                j = i + 2
                while j < n and src[j] != "'":
                    j += 2 if src[j] == "\\" else 1
                content = _ansi_c(src[i + 2:j])
                return self._quoted(content, shlex.quote(content)), min(j + 1, n)
            if src.startswith('$"', i):
                return self._dquote(src, i + 1, depth, dirs)
            return self._dollar(src, i, depth, dirs)
        return char, i + 1

    def _dollar(self, src, i, depth, dirs):
        n = len(src)
        if src.startswith("$((", i):
            end = src.find("))", i + 3)
            return DYNAMIC, n if end < 0 else end + 2
        if src.startswith("$(", i):
            return DYNAMIC, self._list(src, i + 2, ")", depth + 1, list(dirs))
        if src.startswith("${", i):
            end = _match_brace(src, i + 1)
            inner = src[i + 2:end - 1]
            if re.match(r"[A-Za-z_][A-Za-z0-9_]*\Z", inner):
                return "$" + inner, end     # ${NAME} is $NAME: callers may know the variable
            self._substitutions(inner, depth, dirs)
            return DYNAMIC, end
        return "$", i + 1

    def _backtick(self, src, i, depth, dirs):
        n, j = len(src), i + 1
        while j < n and src[j] != "`":
            j += 2 if src[j] == "\\" else 1
        self.read(src[i + 1:j].replace("\\`", "`"), depth + 1, dirs)
        return DYNAMIC, min(j + 1, n)

    def _dquote(self, src, i, depth, dirs):
        """A double-quoted piece, with the commands it runs read and replaced by DYNAMIC."""
        out, j, n = [], i + 1, len(src)
        escaped = False
        while j < n:
            char = src[j]
            if char == "\\":
                if j + 1 >= n or src[j + 1] == "\n":
                    j += 2      # a line continuation, or a backslash with nothing after it
                    continue
                out.append(src[j:j + 2])
                escaped = True
                j += 2
            elif char == '"':
                j += 1
                break
            elif char == "`":
                piece, j = self._backtick(src, j, depth, dirs)
                out.append(piece)
            elif char == "$":
                piece, j = self._dollar(src, j, depth, dirs)
                out.append(piece)
            else:
                end = _IN_QUOTES.match(src, j).end()
                out.append(src[j:end])
                j = end
        inner = "".join(out)
        if len(inner) > LONG_PIECE:
            # The same two escapes shlex resolves inside double quotes.
            content = re.sub(r'\\(["\\])', r"\1", inner) if escaped else inner
            self.literals.append(content)
            return _LITERAL % (len(self.literals) - 1), min(j, n)
        return '"' + inner + '"', min(j, n)

    def _substitutions(self, text, depth, dirs):
        """Run the command substitutions inside text that is otherwise data."""
        i, n = 0, len(text)
        while i < n:
            match = _SUBSTITUTION.search(text, i)
            if not match:
                return
            i = match.start()
            if text[i] == "\\":
                i += 2
            elif text[i] == "`":
                _, i = self._backtick(text, i, depth, dirs)
            else:
                i = self._list(text, i + 2, ")", depth + 1, list(dirs))

    def _word(self, src, i, depth, dirs):
        """The word that follows a redirect operator, unquoted."""
        n = len(src)
        while i < n and src[i] in " \t":
            i += 1
        parts = []
        while i < n:
            match = _WORD.match(src, i)
            if match:
                parts.append(match.group(0))
                i = match.end()
            elif src[i] in "\\'\"$`":
                piece, i = self._piece(src, i, depth, dirs)
                parts.append(piece)
            else:
                break
        return self._unquote("".join(parts)), i

    # ---- redirects and heredocs ----

    def _redirect(self, src, i, state, depth, dirs):
        """Take a redirect, a heredoc or a process substitution out of the current command."""
        buf, n = state["buf"], len(src)
        both = src.startswith("&>", i)
        if both:
            i += 1
        elif buf and buf[-1].isdigit() and (len(buf) == 1 or buf[-2] == _GAP):
            buf.pop()       # a file descriptor written against the operator, as in 2>file
        if src.startswith("<(", i) or src.startswith(">(", i):
            buf.append(DYNAMIC)
            return self._list(src, i + 2, ")", depth + 1, list(dirs))
        if src.startswith("<<<", i):
            word, j = self._word(src, i + 3, depth, dirs)
            state["redirects"].append(("<<<", word))
            return j
        if src.startswith("<<", i):
            j = i + 2
            strip = j < n and src[j] == "-"
            raw, j = _raw_word(src, j + 1 if strip else j)
            delimiter = re.sub(r"['\"\\]", "", raw)
            state["declared"].append([delimiter, strip, delimiter != raw])
            return j
        if src[i] == "<":
            j = i + 2 if src[i + 1:i + 2] in ("&", ">") else i + 1
            word, end = self._word(src, j, depth, dirs)
            if src[i + 1:i + 2] == ">":
                state["redirects"].append((">", word))
            elif src[i + 1:i + 2] != "&":
                state["redirects"].append(("<", word))
            return end
        operator = ">>" if src.startswith(">>", i) else ">"
        duplicate = src.startswith(">&", i)
        j = i + 2 if (operator == ">>" or duplicate or src.startswith(">|", i)) else i + 1
        word, end = self._word(src, j, depth, dirs)
        if duplicate and (word.isdigit() or word == "-"):
            return end      # 2>&1 copies a descriptor and writes no file
        state["redirects"].append((operator, word))
        return end

    def _heredocs(self, src, i, waiting, depth):
        """Read the heredoc bodies that start at src[i]. Returns the index after the last one."""
        n = len(src)
        for delimiter, strip, quoted, command in waiting:
            lines = []
            while i < n:
                end = src.find("\n", i)
                line = src[i:] if end < 0 else src[i:end]
                i = n if end < 0 else end + 1
                if (line.lstrip("\t") if strip else line) == delimiter:
                    break
                lines.append(line)
            body = "\n".join(lines)
            command.heredocs.append(body)
            if not quoted:
                self._substitutions(body, depth, command.dirs)
            family = interpreter(command.name)
            if command.name in SHELLS or command.feeds_shell:
                self.read(body, depth + 1, command.dirs)
            elif family:
                self.parsed.opaque.append((family, body))
        return i

    def _pipe(self, previous, command, depth):
        """Text piped into a shell is a command list."""
        if command.name not in SHELLS or not _reads_stdin(command.argv[1:]):
            return
        previous.feeds_shell = True
        if previous.name in ("echo", "printf"):
            words = [word for word in previous.argv[1:] if not re.match(r"^-[neE]+$", word)]
            self.read(" ".join(words), depth + 1, previous.dirs)
        for body in previous.heredocs:
            self.read(body, depth + 1, previous.dirs)

    # ---- simple commands ----

    def _from_words(self, words, redirects, depth, dirs):
        words = list(words)
        for _ in range(8):
            while words and words[0] in _RESERVED:
                words.pop(0)
            if words and words[0] == "function":
                words = words[2:]
                continue
            break
        if words and words[0] in _HEADERS:
            words = []      # a loop or case header runs nothing itself
        assignments = []
        while words and _ASSIGN.match(words[0]):
            assignments.append(words.pop(0))
        argv, tail = _unwrap(words, assignments)
        command = Command(argv, assignments, redirects, list(dirs), depth, tail)
        self.parsed.commands.append(command)
        self._inside(command, depth)
        return command

    def _inside(self, command, depth):
        """Look inside a command that runs other commands."""
        if not command.argv:
            return
        name, args = command.name, command.argv[1:]
        family = interpreter(name)
        if name in SHELLS:
            code = _dash_c(args)
            if code is not None:
                self.read(code, depth + 1, command.dirs)
            for operator, word in command.redirects:
                if operator == "<<<":
                    self.read(word, depth + 1, command.dirs)
        elif name == "eval":
            self.read(" ".join(args), depth + 1, command.dirs)
        elif name == "su":
            for i, word in enumerate(args[:-1]):
                if word in ("-c", "--command"):
                    self.read(args[i + 1], depth + 1, command.dirs)
        elif name == "find":
            for words in _find_execs(args):
                if depth + 1 > MAX_DEPTH:
                    self.parsed.too_deep = True
                else:
                    self._from_words(words, [], depth + 1, command.dirs)
        elif family:
            for code in _inline_code(family, args):
                self.parsed.opaque.append((family, code))
            for operator, word in command.redirects:
                if operator == "<<<":
                    self.parsed.opaque.append((family, word))


def parse(text):
    """Read a command line. Never raises.

    Nesting too deep to follow sets too_deep. If the reader itself fails, the whole
    text lands in unparsed, so a caller can still refuse what it mentions.
    """
    parsed = Parsed()
    try:
        _Reader(parsed).read(text or "", 0, [])
    except RecursionError:
        parsed.too_deep = True
    except Exception:
        parsed.unparsed.append(text or "")
    return parsed


_NOT_FILES = ("/dev/null", "/dev/stdout", "/dev/stderr", "/dev/tty")
_REMOVERS = frozenset(["rm", "unlink", "rmdir", "touch", "truncate", "shred", "mv"])
_COPIERS = frozenset(["cp", "mv", "install", "ln", "rsync"])
_EDITORS = frozenset(["sed", "gsed", "perl", "ruby"])
_DOWNLOADERS = {"curl": ("-o", "--output"), "wget": ("-O", "--output-document")}


_FIND_OPTIONS = frozenset(["-H", "-L", "-P", "-E", "-X", "-d", "-s", "-x"])
_FIND_PAIRS = frozenset(["-type", "-maxdepth", "-mindepth"])
_FIND_SINGLES = frozenset(["-delete", "-depth", "-print", "-print0", "-xdev", "-mount", "-a", "-and"])
_FIND_EXECS = ("-exec", "-execdir", "-ok", "-okdir")
# Commands a `find -exec` may run on what it finds that remove or replace it, or that this reader cannot see into.
_FIND_WRITERS = _REMOVERS | _COPIERS | SHELLS | frozenset(["xargs", "sudo", "env", "doas"])


def find_parts(args):
    """A `find` command's start folders and name tests: (roots, names).

    names is a list of (pattern, ignore case) that a path must all match, or None when the
    expression is more than -name, -iname, -type and depth tests joined by and.
    """
    i = 0
    while i < len(args) and args[i] in _FIND_OPTIONS:
        i += 1
    roots = []
    while i < len(args) and not args[i].startswith("-") and args[i] not in ("(", ")", "!", ","):
        roots.append(args[i])
        i += 1
    names, rest = [], args[i:]
    j = 0
    while j < len(rest):
        word = rest[j]
        if word in _FIND_EXECS:
            while j < len(rest) and rest[j] not in (";", "+"):
                j += 1
            j += 1
        elif word in ("-name", "-iname") and j + 1 < len(rest):
            names.append((rest[j + 1], word == "-iname"))
            j += 2
        elif word in _FIND_PAIRS and j + 1 < len(rest):
            j += 2
        elif word in _FIND_SINGLES:
            j += 1
        else:
            return roots or ["."], None
    return roots or ["."], names or None


def write_targets(command):
    """Paths a simple command writes, moves or removes, as written. Covers redirects and common file tools.

    Returns (path, how) pairs:
    - "path": the command writes, replaces or removes the path, and with it anything under it
    - "into": a copy lands on the path only when its parent is an existing folder
    - "dest": a copy's destination; an existing folder there keeps what it holds, so only the path itself counts
    - "find": a start folder of `find -delete`; what goes is what the expression matches (see find_parts)
    """
    targets = [(word, "path") for operator, word in command.redirects
               if operator in (">", ">>") and word not in _NOT_FILES and not word.startswith("/dev/fd/")]
    if not command.argv:
        return targets
    name, args = command.name, command.argv[1:]
    plain = [word for word in args if not word.startswith("-")]
    if name == "tee":
        targets += [(word, "path") for word in plain]
    elif name == "dd":
        targets += [(word[3:], "path") for word in args if word.startswith("of=")]
    elif name in _EDITORS:
        letter = r"^-[A-Za-z0-9.]*[iI]" if name in ("sed", "gsed") else r"^-[A-Za-z0-9.]*i"
        in_place = any(word.startswith("--in-place") or re.match(letter, word)
                       for word in args if word.startswith("-"))
        if in_place:
            targets += [(word, "path") for word in plain]
    elif name in _DOWNLOADERS:
        for i, word in enumerate(args):
            flag, joined, value = word.partition("=")
            if flag in _DOWNLOADERS[name]:
                targets.append((value if joined else (args[i + 1] if i + 1 < len(args) else ""), "path"))
    elif name == "find" and ("-delete" in args or any(
            words and (base(words[0]) in _FIND_WRITERS or interpreter(base(words[0]))) for words in _find_execs(args))):
        targets += [(root, "find") for root in find_parts(args)[0]]
    if name in _REMOVERS and name != "mv":
        targets += [(word, "path") for word in plain]
    if name in _COPIERS:
        folder = None
        for i, word in enumerate(args[:-1]):
            if word in ("-t", "--target-directory"):
                folder = args[i + 1]
        sources = [word for word in plain if word != folder]
        if folder is None and len(plain) >= 2:
            folder, sources = plain[-1], plain[:-1]
            # -T (not rsync's), and a source ending in / or /. for cp (BSD) and rsync, write over the folder itself.
            whole = ("--no-target-directory" in args
                     or (name != "rsync" and any(re.match(r"^-[A-Za-z]*T[A-Za-z]*$", word) for word in args))
                     or (name in ("cp", "rsync") and any(word.endswith(("/", "/.")) for word in sources)))
            targets.append((folder, "path" if whole else "dest"))
        elif folder is None and name == "ln" and len(plain) == 1:
            folder = "."        # `ln -s path` makes the link in the current folder
        if folder is not None:
            targets += [(os.path.join(folder, os.path.basename(word.rstrip("/"))), "into") for word in sources]
        if name == "mv":
            targets += [(word, "path") for word in (sources if folder is not None else plain)]   # a move removes its sources
    return targets


if __name__ == "__main__":
    json.dump(parse(sys.stdin.read()).as_dict(), sys.stdout, indent=2)
    sys.stdout.write("\n")
