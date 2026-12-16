// The content scans. Each takes a checkout, a mode (`--staged`, `--tree` or a range) and the
// settings, and returns { status, lines }: status 0 clean, 1 a finding, 2 could not judge. A finding
// names the file, the line and the rule, never the matching text, so a scan cannot become the log
// that leaks what it found.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { addedLines, changedPaths, commitsOf, treeLines } from './changes.mjs';
import { checkoutInfo, CONFIG_FILE, git, gitOut, matcher, regex } from './common.mjs';
import { shapes } from './secrets.mjs';

const linesOf = (repo, mode) => (mode === '--tree' ? treeLines(repo) : addedLines(repo, mode));

/** Credentials in what the change adds. */
export function scanSecrets(repo, mode, config) {
  const s = config.secrets;
  if (!s.enabled) return { status: 0, lines: ['secrets: off in settings'] };
  const skip = matcher(s.allow_paths);
  const rows = linesOf(repo, mode).filter((r) => !skip(r.path));
  const allows = s.allow.map((a, i) => ({
    shape: a.shape, paths: matcher(a.paths ?? ['*']), line: a.line ? regex(a.line, `secrets.allow[${i}]`) : null,
  }));
  const lines = [];
  for (const [name, source] of shapes(s.extra_patterns)) {
    const re = regex(source, name);
    const hits = new Set();
    for (const r of rows) {
      if (!re.test(r.text)) continue;
      if (allows.some((a) => a.shape === name && a.paths(r.path) && (!a.line || a.line.test(r.text)))) continue;
      hits.add(`${r.path}:${r.line}`);
    }
    for (const at of hits) lines.push(`${at}: an added line looks like a credential (${name})`);
  }
  return { status: lines.length ? 1 : 0, lines: lines.length ? lines : [`secrets: clean (${rows.length} lines read)`] };
}

// Nothing an address may hold sits just before an allowed form.
const EDGE = '(?<![A-Za-z0-9._%+-])';

const PRESETS = {
  'private-facts': [
    { name: 'home path', pattern: `/(${['Us', 'ers'].join('')}|home)/[A-Za-z][A-Za-z0-9._-]*/` },
    { name: 'email address', pattern: '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\\.[A-Za-z0-9-]+)*\\.[A-Za-z]{2,}', allow: [
      // Each allowed form is a whole address, never a piece of one: a longer address that merely
      // contains a noreply mailbox or an example domain is still an address.
      `${EDGE}noreply@[A-Za-z0-9.-]+`,
      `${EDGE}[A-Za-z0-9._%+-]+@example\\.(com|org|net)(?![A-Za-z0-9-]|\\.[A-Za-z0-9])`,
      `${EDGE}git@[A-Za-z0-9.-]+:`,
      // GitHub's public support address, which Dependabot signs every commit with.
      `${EDGE}support@github\\.com(?![A-Za-z0-9-]|\\.[A-Za-z0-9])`,
    ] },
  ],
};

/** The denylist file's text, or '' when none is set or it is not there (CI has no copy). A relative
 *  path is read from the main checkout's folder, so every worktree shares one file. */
export function denylistText(repo, file) {
  if (!file) return '';
  const at = path.isAbsolute(file) ? file : path.join(checkoutInfo(repo).mainCheckout, file);
  return existsSync(at) ? readFileSync(at, 'utf8') : '';
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The denylist outside the repository: one entry a line, trimmed, matched whatever the case. `#`
 *  starts a comment line. `re:<pattern>` is the regex after the prefix, `text:<text>` is that text
 *  taken literally, and a line with no prefix is one whole regex, a `|` in it included. A finding
 *  names the line by number only: no part of a line is ever printed. A line that is not a valid
 *  pattern, or that matches an empty line and so would match every line, stops the scan. */
function denylist(repo, file) {
  const rules = [];
  denylistText(repo, file).split(/\r?\n/).forEach((l, i) => {
    const line = l.trim();
    if (!line || line.startsWith('#')) return;
    const pattern = line.startsWith('re:') ? line.slice(3).trim()
      : line.startsWith('text:') ? escapeRe(line.slice(5).trim()) : line;
    let re;
    try { re = new RegExp(pattern, 'i'); } catch { throw new Error(`${file} line ${i + 1} is not a valid pattern`); }
    if (re.test('')) throw new Error(`${file} line ${i + 1} matches an empty line, so it would match every line`);
    rules.push({ name: `denylist entry (line ${i + 1})`, pattern, flags: 'i', denylist: true });
  });
  return rules;
}

/** Whether a line is exempt from the denylist: `content.denylist_allow` entries, `{"paths", "line"}`,
 *  for attribution such as a manifest's author name. `line` is required and may not match an empty
 *  line; `paths`, when given, is a list of at least one pattern. An entry that would exempt every
 *  line stops the scan instead of silently turning the denylist off. */
function denylistAllowed(c) {
  const allows = (c.denylist_allow ?? []).map((a, i) => {
    const name = `content.denylist_allow[${i}]`;
    if (!a || typeof a !== 'object' || Array.isArray(a)) throw new Error(`${name} must be an object {"paths", "line"}`);
    if (typeof a.line !== 'string' || !a.line) throw new Error(`${name} needs a "line" pattern`);
    const paths = a.paths ?? ['*'];
    if (!Array.isArray(paths) || !paths.length || !paths.every((p) => typeof p === 'string' && p)) {
      throw new Error(`${name} "paths" must be a list of at least one pattern`);
    }
    const line = regex(a.line, name, 'i');
    if (line.test('')) throw new Error(`${name} "line" matches an empty line, so it would exempt every line`);
    return { paths: matcher(paths), line };
  });
  return (r) => allows.some((a) => a.paths(r.path) && a.line.test(r.text));
}

function presetRules(c) {
  return c.presets.flatMap((p) => {
    if (!PRESETS[p]) throw new Error(`content.presets names '${p}', which is not a preset (${Object.keys(PRESETS).join(', ')})`);
    return PRESETS[p];
  });
}

/** The names of the preset and denylist rules a commit message breaks. A message has no path, so
 *  the project's path-scoped line rules do not apply to it. The matching text is never returned. */
export function messageFacts(repo, message, config) {
  const body = message.split('\n').filter((l) => !l.startsWith('#'));
  const hits = [];
  for (const rule of [...presetRules(config.content), ...denylist(repo, config.content.denylist_file)]) {
    const re = regex(rule.pattern, rule.name, rule.flags ?? '');
    const allow = (rule.allow ?? []).map((a) => regex(a, `${rule.name} allow`, 'g'));
    if (body.some((l) => re.test(allow.reduce((t, a) => t.replace(a, ''), l)))) hits.push(rule.name);
  }
  return [...new Set(hits)];
}

/** Forbidden paths and the project's line rules, on what the change adds. */
export function scanContent(repo, mode, config) {
  const c = config.content;
  const lines = [];
  const skip = matcher(c.skip_paths);
  if (mode !== '--tree') {
    const forbidden = matcher(c.forbidden_paths);
    const paths = changedPaths(repo, mode);
    for (const p of paths) if (forbidden(p) || p.startsWith('"')) lines.push(`${p}: this path may not be committed${p.startsWith('"') ? ' (a name git must quote)' : ''}`);
    if (paths.includes(CONFIG_FILE)) {
      process.stdout.write(`[gate-scan] note: this change edits the gate's own settings (${CONFIG_FILE}); read its skip and allow lists\n`);
    }
  }
  const rules = [...presetRules(c), ...c.rules, ...denylist(repo, c.denylist_file)];
  if (rules.length) {
    const rows = linesOf(repo, mode).filter((r) => !skip(r.path));
    const attribution = denylistAllowed(c);
    for (const [i, rule] of rules.entries()) {
      const name = rule.name ?? `content rule ${i + 1}`;
      const re = regex(rule.pattern, name, rule.flags ?? '');
      const allow = (rule.allow ?? []).map((a) => regex(a, `${name} allow`, 'g'));
      const inPaths = rule.paths?.length ? matcher(rule.paths) : () => true;
      const outPaths = matcher(rule.skip_paths ?? []);
      for (const r of rows) {
        if (!inPaths(r.path) || outPaths(r.path)) continue;
        if (rule.denylist && attribution(r)) continue;
        const text = allow.reduce((t, a) => t.replace(a, ''), r.text);
        if (re.test(text)) lines.push(`${r.path}:${r.line}: ${name}`);
      }
    }
  }
  return { status: lines.length ? 1 : 0, lines: lines.length ? lines : [`content: clean (${rules.length} rule(s))`] };
}

/** Every file the change adds carries the project's licence header in its first lines. */
export function scanHeaders(repo, mode, config) {
  const h = config.headers;
  if (!h.text) return { status: 0, lines: ['headers: no header text set'] };
  const covered = new RegExp(`\\.(${h.extensions.map((e) => e.replace(/\W/g, '')).join('|')})$`);
  const skip = matcher(h.skip_paths);
  let list; let read;
  if (mode === '--tree') {
    list = gitOut(repo, ['-c', 'core.quotePath=false', 'ls-files']).split('\n');
    read = (f) => (existsSync(path.join(repo, f)) ? readFileSync(path.join(repo, f), 'utf8') : null);
  } else if (mode === '--staged') {
    list = gitOut(repo, ['-c', 'core.quotePath=false', 'diff', '--cached', '--name-only', '--diff-filter=A', '--no-renames']).split('\n');
    read = (f) => { const r = git(repo, ['show', `:${f}`]); return r.ok ? r.out : null; };
  } else {
    const tip = mode.replace(/^.*\.\.\.?/, '') || 'HEAD';
    list = gitOut(repo, ['-c', 'core.quotePath=false', 'diff', '--name-only', '--diff-filter=A', '--no-renames', mode]).split('\n');
    read = (f) => { const r = git(repo, ['show', `${tip}:${f}`]); return r.ok ? r.out : null; };
  }
  const files = list.filter((f) => f && covered.test(f) && !skip(f));
  const lines = [];
  for (const f of files) {
    const text = read(f);
    if (text === null) continue;
    if (!text.split('\n').slice(0, h.lines).some((l) => l.includes(h.text))) lines.push(`${f}: no licence header ("${h.text}" in the first ${h.lines} lines)`);
  }
  return { status: lines.length ? 1 : 0, lines: lines.length ? lines : [`headers: ${files.length} covered file(s) carry the header`] };
}

const trailerRe = (name) => new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:[ \\t]*\\S`, 'mi');

/** The message rules for one change: its paths, its message, and how to ask whether a path exists in it. */
export function judgeMessage({ paths, message, exists }, config) {
  const m = config.message;
  const body = message.split('\n').filter((l) => !l.startsWith('#')).join('\n');
  const problems = [];
  for (const rule of m.require_trailer) {
    const hit = paths.filter(matcher(rule.paths ?? []));
    if (hit.length && !trailerRe(rule.trailer).test(body)) {
      problems.push(`touches ${hit.slice(0, 3).join(', ')}${hit.length > 3 ? ` and ${hit.length - 3} more` : ''}: add a line "${rule.trailer}: <${rule.hint ?? 'what was checked'}>"`);
    }
  }
  for (const group of m.together) {
    for (const member of group.paths ?? []) {
      if (!exists(member)) return { status: 2, problems: [`message.together '${group.group}' names ${member}, which is gone: drop it from the settings`] };
    }
    const changed = (group.paths ?? []).filter((p) => paths.includes(p));
    if (changed.length && changed.length < group.paths.length) {
      const escape = new RegExp(`^Together-exempt:[ \\t]*${group.group.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:[ \\t]*\\S`, 'mi');
      if (!escape.test(body)) {
        const left = group.paths.filter((p) => !changed.includes(p));
        problems.push(`changes ${changed.join(', ')} of '${group.group}' but not ${left.join(', ')}: change them together, or add "Together-exempt: ${group.group}: <why>"`);
      }
    }
  }
  return { status: problems.length ? 1 : 0, problems };
}

/** The message rules over every commit of a range. */
export function scanMessages(repo, range, config) {
  const m = config.message;
  const facts = config.content.presets.length > 0 || Boolean(config.content.denylist_file);
  if (!m.require_trailer.length && !m.together.length && !facts) return { status: 0, lines: ['messages: no rules set'] };
  const lines = [];
  let status = 0;
  for (const sha of commitsOf(repo, range)) {
    const paths = gitOut(repo, ['-c', 'core.quotePath=false', 'diff-tree', '--root', '--no-commit-id', '--name-only', '-r', '-m', '--first-parent', '--no-renames', sha])
      .split('\n').filter(Boolean);
    const message = gitOut(repo, ['log', '-1', '--format=%B', sha]);
    const exists = (p) => git(repo, ['cat-file', '-e', `${sha}:${p}`]).ok;
    const r = judgeMessage({ paths: [...new Set(paths)], message, exists }, config);
    status = Math.max(status, r.status);
    for (const p of r.problems) lines.push(`${sha.slice(0, 12)} ${p}`);
    for (const name of messageFacts(repo, message, config)) {
      status = Math.max(status, 1);
      lines.push(`${sha.slice(0, 12)} message: ${name}`);
    }
  }
  return { status, lines: lines.length ? lines : ['messages: every commit carries what its paths ask for'] };
}
