"""Secret shapes.

find(text) reports strings that look like live credentials: private key blocks,
cloud and API key formats, database URLs that carry a password, and secret-named
settings given a long generated value. Placeholders and variable references pass,
so `${API_KEY}`, `<REDACTED>` and documented example keys are not reported.
"""
import re

_PLACEHOLDER = re.compile(
    r"(?i)example|sample|placeholder|changeme|change[_-]me|dummy|fake|redacted|your[_-]|x{4,}|\*{3,}"
    r"|<[^>\s]+>|\$\{|\$\(|\{\{|\.{3}|process\.env|os\.environ|getenv")

_LOCAL_HOSTS = ("localhost", "127.0.0.1", "0.0.0.0", "::1", "[::1]", "host.docker.internal")
# Values that are long and mixed but not secret: paths, URLs, and keys that are public by design.
_PATH_OR_URL = re.compile(r"^(?:[.~]{0,2}/|[A-Za-z]:\\|pk_(?:test|live)_)|://")


def _generated(value):
    """True when a value looks generated, not written by hand: several kinds of character, or long hex."""
    if re.match(r"^[0-9a-fA-F]{32,}$", value):
        return True
    digits = sum(char.isdigit() for char in value)
    letters = sum(char.isalpha() for char in value)
    lower = any(char.islower() for char in value)
    upper = any(char.isupper() for char in value)
    if lower and upper and digits:
        return True
    return len(value) >= 20 and digits >= 4 and letters >= 4


def _generated_match(match):
    return _generated(match.group(0))


# (label, pattern, extra test on the match or None). Prefixes are fixed by the issuers, so a match is rarely wrong.
_SHAPES = [
    ("cloud access key id (AKIA or ASIA prefix)", re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b"), None),
    ("cloud secret access key", re.compile(
        r"(?i)aws_secret_access_key[\"']?\s*[:=]\s*[\"']?[A-Za-z0-9/+]{40}(?![A-Za-z0-9/+])"), None),
    ("code-host access token", re.compile(
        r"\b(?:gh[pousr]_[0-9A-Za-z]{36,}|github_pat_[0-9A-Za-z_]{40,}|glpat-[0-9A-Za-z_-]{20,})"), None),
    ("chat-platform token (xox prefix)", re.compile(r"\bxox[abeprs]-[0-9A-Za-z-]{10,}"), None),
    ("cloud API key (AIza prefix)", re.compile(r"\bAIza[0-9A-Za-z_-]{35}(?![0-9A-Za-z_-])"), None),
    ("payment live key", re.compile(r"\b[sr]k_live_[0-9A-Za-z]{16,}"), None),
    ("AI service API key (sk- prefix)", re.compile(r"\bsk-(?:ant|proj|svcacct)-[A-Za-z0-9_-]{20,}"), None),
    ("AI service API key (sk- prefix)", re.compile(r"\bsk-[A-Za-z0-9]{32,}\b"), _generated_match),
    ("package registry token (npm_ prefix)", re.compile(r"\bnpm_[A-Za-z0-9]{36}\b"), None),
]

_KEY_HEADER = re.compile("-----BEGIN [A-Z0-9 ]{0,40}PRIVATE" + r" KEY(?: BLOCK)?-----")
_KEY_BODY = re.compile(r"[A-Za-z0-9+/=]{40,}")

_SCHEMES = r"(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?|mssql|sqlserver)"
_DATABASE_URL = re.compile(
    r"(?i)\b" + _SCHEMES + r":" + r"//([^\s:/@\"']*):([^\s@/\"']+)@([^\s/:?\"']+)")

_NAMES = r"(?:api[_-]?key|secret|token|passw(?:or)?d|passwd|private[_-]?key|access[_-]?key)"
_QUOTED_SETTING = re.compile(r"(?i)" + _NAMES + r"[\"']?\s*(?:=>|:=|=|:)\s*([\"'])([^\"'\s]{16,})\1")
_ENV_SETTING = re.compile(
    r"(?m)^[ \t]*(?:export[ \t]+)?[A-Z0-9_]*(?:API_?KEY|SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE_KEY|ACCESS_KEY)"
    r"[ \t]*=[ \t]*([^\s\"'#$<{]{16,})[ \t]*(?:#.*)?$")


def _private_keys(text):
    for match in _KEY_HEADER.finditer(text):
        window = text[match.end():match.end() + 400].replace("\\n", "\n").replace("\\r", "\n")
        body = _KEY_BODY.search(window)
        if body and _generated(body.group(0)) and not _PLACEHOLDER.search(window[:body.start()]):
            yield match.start()


def _database_urls(text):
    for match in _DATABASE_URL.finditer(text):
        password, host = match.group(2), match.group(3).lower()
        if password[:1] in "$<{%[" or _PLACEHOLDER.search(match.group(0)):
            continue
        if host in _LOCAL_HOSTS or "." not in host:
            continue        # a local or same-network service, where a development password is normal
        yield match.start()


def _settings(text):
    for pattern in (_QUOTED_SETTING, _ENV_SETTING):
        for match in pattern.finditer(text):
            value = match.group(match.lastindex)
            if _PLACEHOLDER.search(match.group(0)) or _PATH_OR_URL.search(value):
                continue
            if _generated(value):
                yield match.start()


def compile_extra(patterns):
    """Compile a project's own patterns. Returns (compiled, problems)."""
    compiled, problems = [], []
    for number, source in enumerate(patterns, 1):
        try:
            compiled.append(("project pattern %d" % number, re.compile(source)))
        except re.error as error:
            problems.append("secrets_guard.extra_patterns item %d is not a valid pattern (%s)" % (number, error))
    return compiled, problems


def find(text, generic=True, extra=(), limit=3):
    """Secret-shaped strings in text, as (label, line number) pairs in line order."""
    if not text:
        return []
    hits = []

    def add(label, position):
        hits.append((text.count("\n", 0, position) + 1, label))

    for label, pattern, test in _SHAPES:
        for match in pattern.finditer(text):
            if _PLACEHOLDER.search(match.group(0)) or (test and not test(match)):
                continue
            add(label, match.start())
            break
    for position in _private_keys(text):
        add("private key block", position)
        break
    for position in _database_urls(text):
        add("database URL with a password", position)
        break
    if generic:
        for position in _settings(text):
            add("secret-named setting with a long literal value", position)
            break
    for label, pattern in extra:
        match = pattern.search(text)
        if match and not _PLACEHOLDER.search(match.group(0)):
            add(label, match.start())
    hits.sort()
    return [(label, line) for line, label in hits[:limit]]


def redact(text):
    """Text with every recognised credential replaced, for logs."""
    for _, pattern, _ in _SHAPES:
        text = pattern.sub("[secret]", text)
    text = _DATABASE_URL.sub("[database url]", text)
    text = _QUOTED_SETTING.sub("[secret setting]", text)
    return text
