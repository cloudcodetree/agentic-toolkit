// Lint a plugin against plugins/CONVENTIONS.md. Returns a list of problems, empty when clean.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, parseFrontmatter } from './harvest.mjs';

const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}\u{2B55}]/u;
const TEXT_EXT = new Set(['.md', '.json', '.js', '.mjs', '.sh', '.py', '.txt', '.yaml', '.yml', '']);
const MODELS = new Set(['haiku', 'sonnet', 'opus']);
const LIMITS = { agentBody: 70, skillBody: 120, commandBody: 60, agentDescription: 300, skillDescription: 400 };

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const body = (text) => text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').trim();
const lineCount = (text) => text.split('\n').length;

function sectionsInOrder(text, wanted) {
  const found = [...text.matchAll(/^## (.+)$/gm)].map((m) => m[1].trim());
  let position = -1;
  for (const name of wanted) {
    const at = found.indexOf(name);
    if (at === -1) return `missing section "## ${name}"`;
    if (at < position) return `section "## ${name}" is out of order`;
    position = at;
  }
  return null;
}

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.isFile() && entry.name !== '.DS_Store') out.push(full);
  }
  return out;
}

// One private term per line in tools/harvest/.data/banned-terms.txt, each a regular expression.
// The file is optional and gitignored: it names what must never appear in a tracked plugin.
export function loadBanned(repoRoot) {
  const file = path.join(repoRoot, DATA_DIR, 'banned-terms.txt');
  if (!fs.existsSync(file)) return null;
  const terms = fs.readFileSync(file, 'utf8').split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('#'));
  return terms.length ? new RegExp(terms.join('|'), 'i') : null;
}

// `rel` is the plugin's folder under plugins/: <domain>/<plugin>.
export function lintPlugin(repoRoot, rel, { banned = null, marketplace = null } = {}) {
  const root = path.join(repoRoot, 'plugins', rel);
  const [domain, name] = rel.split('/');
  const problems = [];
  const bad = (file, message) => problems.push(`${name}/${file}: ${message}`);
  if (!name || !name.startsWith(`${domain}-`)) bad('.', `must sit at plugins/<domain>/<domain>-<function>, found plugins/${rel}`);
  if (/claude|anthropic/i.test(name ?? '')) bad('.', 'a plugin name must not contain "claude" or "anthropic": it reads as one of Anthropic\'s own');

  const manifestRel = path.join('.claude-plugin', 'plugin.json');
  try {
    const manifest = readJson(path.join(root, manifestRel));
    for (const key of ['name', 'version', 'description', 'author']) if (!manifest[key]) bad(manifestRel, `missing "${key}"`);
    if (manifest.name !== name) bad(manifestRel, 'name does not match the folder');
  } catch (error) {
    bad(manifestRel, `unreadable: ${error.message}`);
  }

  const readme = path.join(root, 'README.md');
  const marketName = marketplace ?? (fs.existsSync(path.join(repoRoot, '.claude-plugin', 'marketplace.json'))
    ? readJson(path.join(repoRoot, '.claude-plugin', 'marketplace.json')).name : null);
  if (!fs.existsSync(readme)) bad('README.md', 'missing');
  else {
    const text = fs.readFileSync(readme, 'utf8');
    if (!text.startsWith(`# ${name}\n`)) bad('README.md', `first line must be "# ${name}"`);
    if (marketName && !text.includes(`claude plugin install ${name}@${marketName}`)) {
      bad('README.md', `missing the install line "claude plugin install ${name}@${marketName}"`);
    }
  }

  for (const full of fs.existsSync(root) ? walk(root) : []) {
    const rel = path.relative(root, full);
    if (!TEXT_EXT.has(path.extname(full))) continue;
    const text = fs.readFileSync(full, 'utf8');
    // The author field is deliberate attribution, not a leak.
    const scan = rel === manifestRel ? text.replace(/"author"\s*:\s*\{[^}]*\}/, '"author": {}') : text;
    scan.split('\n').forEach((line, index) => {
      const hit = banned?.exec(line);
      if (hit) bad(`${rel}:${index + 1}`, `private or banned term "${hit[0]}"`);
      if (EMOJI.test(line)) bad(`${rel}:${index + 1}`, 'emoji');
    });

    const parts = rel.split(path.sep);
    const file = parts.at(-1);
    if (parts[0] === 'agents' && file.endsWith('.md')) {
      if (parts.length !== 2) bad(rel, 'agents/ must be flat');
      const fm = parseFrontmatter(text);
      const keys = Object.keys(fm);
      if (!keys.length) { bad(rel, 'no frontmatter'); continue; }
      if (keys.slice(0, 4).join() !== 'name,description,tools,model') bad(rel, 'frontmatter must start with name, description, tools, model in that order');
      if (fm.name !== file.slice(0, -3)) bad(rel, 'name does not match the file name');
      if (!/^Use (when|to)\b/.test(fm.description ?? '')) bad(rel, 'description must start with "Use when" or "Use to"');
      if ((fm.description ?? '').length > LIMITS.agentDescription) bad(rel, `description is ${fm.description.length} characters, limit ${LIMITS.agentDescription}`);
      if (!MODELS.has(fm.model)) bad(rel, 'model must be haiku, sonnet or opus');
      const order = sectionsInOrder(body(text), ['Scope', 'Process', 'Output', 'Rules']);
      if (order) bad(rel, order);
      if (lineCount(body(text)) > LIMITS.agentBody) bad(rel, `body is ${lineCount(body(text))} lines, limit ${LIMITS.agentBody}`);
    } else if (parts[0] === 'skills' && file === 'SKILL.md') {
      if (parts.length !== 3) bad(rel, 'a skill must be skills/<name>/SKILL.md');
      const fm = parseFrontmatter(text);
      if (!Object.keys(fm).length) { bad(rel, 'no frontmatter'); continue; }
      if (fm.name !== parts[1]) bad(rel, 'name does not match the folder name');
      if (!(fm.description ?? '').includes('Use when')) bad(rel, 'description must contain "Use when"');
      if ((fm.description ?? '').length > LIMITS.skillDescription) bad(rel, `description is ${fm.description.length} characters, limit ${LIMITS.skillDescription}`);
      const order = sectionsInOrder(body(text), ['When to use', 'Inputs', 'Steps', 'Output', 'Checks']);
      if (order) bad(rel, order);
      if (lineCount(body(text)) > LIMITS.skillBody) bad(rel, `body is ${lineCount(body(text))} lines, limit ${LIMITS.skillBody}`);
    } else if (parts[0] === 'commands' && file.endsWith('.md')) {
      if (parts.length !== 2) bad(rel, 'commands/ must be flat');
      if (!parseFrontmatter(text).description) { bad(rel, 'needs frontmatter with a description'); continue; }
      if (lineCount(body(text)) > LIMITS.commandBody) bad(rel, `body is ${lineCount(body(text))} lines, limit ${LIMITS.commandBody}`);
    } else if (parts[0] === 'workflows' && /\.m?js$/.test(file)) {
      if (!text.trimStart().startsWith('export const meta')) bad(rel, 'must begin with "export const meta"');
    }
  }

  if (fs.existsSync(path.join(root, 'hooks'))) {
    try {
      if (!readJson(path.join(root, 'hooks', 'hooks.json')).hooks) bad('hooks/hooks.json', 'needs a top-level "hooks" key');
    } catch (error) {
      bad('hooks/hooks.json', `missing or unreadable: ${error.message}`);
    }
    const tests = path.join(root, 'tests');
    if (!fs.existsSync(tests) || !fs.readdirSync(tests).some((f) => f.endsWith('.test.mjs'))) {
      bad('tests/', 'a plugin with hooks needs tests/*.test.mjs');
    }
  }
  return problems;
}
