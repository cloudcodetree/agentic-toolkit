// Read a project folder and report what it is: stacks, exact commands, the permission rules each stack
// needs, the plugins and MCP servers that fit, and what Claude Code setup it already has.
// Reads only. Never writes, never runs a project command, never uses the network.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { exists, isDir, loadData, parseArgs, pathMatches, readJson, readText } from './common.mjs';

const SKIP = new Set(['node_modules', '.git', 'dist', 'build', 'target', 'vendor', '.venv', 'venv', '__pycache__', '.next', 'out', 'coverage']);
const WORKSPACES = ['packages', 'apps', 'services', 'libs', 'crates'];
const SOURCE = /\.(js|jsx|ts|tsx|mjs|cjs|py|go|rs|java|kt|swift|c|cc|cpp|h|hpp|cs|rb|php|dart|scala|ex|exs)$/;
const NPM_INIT_TEST = /no test specified/;

const subdirs = (dir) => {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.') && !SKIP.has(d.name))
      .map((d) => path.join(dir, d.name));
  } catch { return []; }
};

// Folders a stack marker may sit in: the root, each child, and each child of a workspace folder.
function candidateDirs(root) {
  const out = [root];
  for (const child of subdirs(root)) {
    out.push(child);
    if (WORKSPACES.includes(path.basename(child))) out.push(...subdirs(child));
  }
  return out;
}

const fill = (template, vars) => template.replace(/\{(\w+)\}/g, (_, key) => vars[key] ?? '');

function pickManager(dir, root, managers, fallback) {
  for (const [id, m] of Object.entries(managers)) {
    if (m.lockfiles.some((f) => exists(path.join(dir, f)) || exists(path.join(root, f)))) return { id, locked: true };
  }
  return { id: fallback, locked: false };
}

function nodeStack(dir, root, spec) {
  const pkg = readJson(path.join(dir, 'package.json')) ?? {};
  const scripts = pkg.scripts ?? {};
  const deps = new Set(['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'].flatMap((k) => Object.keys(pkg[k] ?? {})));
  let { id: manager, locked } = pickManager(dir, root, spec.managers, 'npm');
  if (!locked && typeof pkg.packageManager === 'string') {
    const named = pkg.packageManager.split('@')[0];
    if (spec.managers[named]) manager = named;
  }
  const m = spec.managers[manager];
  const vars = { exec: m.exec };
  const has = (name) => deps.has(name);
  const cmd = {};
  cmd.install = manager === 'npm' && !locked ? 'npm install' : m.install;
  if (scripts.build) cmd.build = `${m.run} build`;
  if (scripts.test && !NPM_INIT_TEST.test(scripts.test)) cmd.test = m.test;
  if (has('vitest')) cmd.oneTest = fill(spec.tools.vitest.oneTest, vars);
  else if (has('jest')) cmd.oneTest = fill(spec.tools.jest.oneTest, vars);
  else if (/node --test/.test(scripts.test ?? '')) cmd.oneTest = 'node --test <file>';
  if (scripts.lint) cmd.lint = `${m.run} lint`;
  else if (has('eslint')) cmd.lint = fill(spec.tools.eslint.lint, vars);
  if (scripts.format) cmd.format = `${m.run} format`;
  else if (has('prettier')) cmd.format = fill(spec.tools.prettier.format, vars);
  const typecheck = ['typecheck', 'type-check'].find((s) => scripts[s]);
  if (typecheck) cmd.typecheck = `${m.run} ${typecheck}`;
  else if (has('typescript') && exists(path.join(dir, 'tsconfig.json'))) cmd.typecheck = fill(spec.tools.typescript.typecheck, vars);
  if (scripts.dev) cmd.run = `${m.run} dev`;
  else if (scripts.start) cmd.run = `${m.run} start`;

  const safe = new RegExp(spec.safeScripts);
  const allow = [`Bash(${m.test} *)`, ...Object.keys(scripts).filter((s) => safe.test(s) && s !== 'test').map((s) => `Bash(${m.run} ${s} *)`)];
  for (const [tool, t] of Object.entries(spec.tools)) if (has(tool)) allow.push(...t.allow.map((rule) => fill(rule, vars)));
  return {
    manager, commands: cmd, hasDep: has,
    permissions: { allow: [...spec.permissions.allow, ...allow], ask: [...spec.permissions.ask, ...m.ask] },
    description: pkg.description,
  };
}

function pythonStack(dir, root, spec) {
  const read = (f) => readText(path.join(dir, f)) ?? '';
  const pyproject = read('pyproject.toml');
  const reqFiles = (() => { try { return fs.readdirSync(dir).filter((f) => /^requirements.*\.txt$/.test(f)); } catch { return []; } })();
  const text = [pyproject, ...reqFiles.map(read), read('setup.cfg'), read('setup.py'), read('Pipfile')].join('\n');
  const has = (name) => new RegExp(`(^|["'\\s,\\[])${name.replace(/[.+-]/g, '[-_.]')}(\\s*[<>=!~\\[;,"']|\\s*$)`, 'im').test(text);
  let { id: manager } = pickManager(dir, root, spec.managers, 'pip');
  if (manager === 'pip') {
    if (/^\[tool\.poetry\]/m.test(pyproject)) manager = 'poetry';
    else if (/^\[tool\.uv\]/m.test(pyproject)) manager = 'uv';
    else if (exists(path.join(dir, 'Pipfile'))) manager = 'pipenv';
  }
  const m = spec.managers[manager];
  const vars = { prefix: m.prefix };
  const configured = (tool, files) => new RegExp(`^\\[tool\\.${tool}`, 'm').test(pyproject) || files.some((f) => exists(path.join(dir, f))) || has(tool);
  const cmd = {};
  const extras = pyproject.match(/^\[project\.optional-dependencies\]\s*\n([\s\S]*?)(?=^\[|(?![\s\S]))/m)?.[1] ?? '';
  const devExtra = /^dev\s*=/m.test(extras);
  cmd.install = manager === 'pip' && !reqFiles.length ? `pip install -e ${devExtra ? '".[dev]"' : '.'}` : m.install;
  if (configured('pytest', ['pytest.ini', 'conftest.py', 'tests'])) {
    cmd.test = fill(spec.commands.test, vars);
    cmd.oneTest = fill(spec.commands.oneTest, vars);
  }
  if (configured('ruff', ['ruff.toml', '.ruff.toml'])) {
    cmd.lint = fill(spec.tools.ruff.lint, vars);
    cmd.format = fill(spec.tools.ruff.format, vars);
  } else if (configured('black', [])) cmd.format = fill(spec.tools.black.format, vars);
  if (configured('mypy', ['mypy.ini'])) cmd.typecheck = fill(spec.tools.mypy.typecheck, vars);
  else if (configured('pyright', ['pyrightconfig.json'])) cmd.typecheck = fill(spec.tools.pyright.typecheck, vars);
  const description = pyproject.match(/^description\s*=\s*["'](.+?)["']/m)?.[1];
  return {
    manager, commands: cmd, hasDep: has, description,
    permissions: { allow: [...spec.permissions.allow, ...(m.allow ?? [])], ask: [...spec.permissions.ask, ...(m.ask ?? [])] },
  };
}

function staticStack(dir, id, spec) {
  const cmd = { install: Object.values(spec.managers)[0].install, ...spec.commands };
  let text = '';
  if (id === 'go') {
    text = readText(path.join(dir, 'go.mod')) ?? '';
    if (['.golangci.yml', '.golangci.yaml', '.golangci.toml'].some((f) => exists(path.join(dir, f)))) cmd.lint = spec.tools['golangci-lint'].lint;
  } else {
    text = readText(path.join(dir, 'Cargo.toml')) ?? '';
  }
  const has = id === 'go'
    ? (name) => text.includes(name)
    : (name) => new RegExp(`^\\s*${name.replace(/[-_]/g, '[-_]')}\\s*=|^\\[dependencies\\.${name}\\]`, 'm').test(text);
  const description = id === 'rust' ? text.match(/^description\s*=\s*"(.+?)"/m)?.[1] : undefined;
  return { manager: Object.keys(spec.managers)[0], commands: cmd, hasDep: has, description, permissions: { ...spec.permissions } };
}

export function detectStacks(root) {
  const specs = loadData('stacks.json');
  const found = [];
  for (const dir of candidateDirs(root)) {
    for (const [id, spec] of Object.entries(specs)) {
      if (!spec.markers.some((f) => exists(path.join(dir, f)))) continue;
      // A workspace member of a stack already found at the root is part of that stack.
      if (dir !== root && found.some((s) => s.id === id && s.dir === '.')) continue;
      const detail = id === 'node' ? nodeStack(dir, root, spec) : id === 'python' ? pythonStack(dir, root, spec) : staticStack(dir, id, spec);
      found.push({ id, label: spec.label, dir: path.relative(root, dir) || '.', lsp: spec.lsp, ...detail });
    }
  }
  return found;
}

function hasSource(root, depth = 2) {
  const walk = (dir, level) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return false; }
    for (const e of entries) {
      if (e.isFile() && SOURCE.test(e.name)) return true;
      if (e.isDirectory() && level < depth && !e.name.startsWith('.') && !SKIP.has(e.name) && walk(path.join(dir, e.name), level + 1)) return true;
    }
    return false;
  };
  return walk(root, 0);
}

// Each hit is a short evidence string. `rules` holds any of deps, files, dirs, contains, code.
function evidence(root, rules, ctx) {
  if (!rules) return [];
  const hits = [];
  if (rules.code && ctx.code) hits.push('code project');
  for (const dep of rules.deps ?? []) if (ctx.stacks.some((s) => s.hasDep(dep))) hits.push(`dependency ${dep}`);
  for (const file of rules.files ?? []) if (pathMatches(root, file)) hits.push(`file ${file}`);
  for (const dir of rules.dirs ?? []) if (isDir(path.join(root, dir))) hits.push(`folder ${dir}`);
  for (const c of rules.contains ?? []) {
    if (new RegExp(c.pattern, 'i').test(readText(path.join(root, c.file)) ?? '')) hits.push(`${c.file} mentions ${c.pattern.replace(/\\/g, '')}`);
  }
  return hits;
}

// The marketplace listing: --catalog, else the marketplace folder this plugin was loaded from,
// else the install location Claude Code recorded for the marketplace.
export function findCatalog(explicit, marketplace) {
  const listing = (dir) => path.join(dir, '.claude-plugin', 'marketplace.json');
  if (explicit === 'none') return null;
  if (explicit) {
    if (!exists(listing(explicit))) throw new Error(`no .claude-plugin/marketplace.json under ${explicit}`);
    return explicit;
  }
  let dir = process.env.CLAUDE_PLUGIN_ROOT;
  for (let i = 0; dir && i < 5; i += 1, dir = path.dirname(dir)) if (exists(listing(dir))) return dir;
  try {
    const known = readJson(path.join(os.homedir(), '.claude', 'plugins', 'known_marketplaces.json'));
    const at = known?.[marketplace]?.installLocation;
    if (at && exists(listing(at))) return at;
  } catch { /* an unreadable record means no catalog */ }
  return null;
}

export function readCatalog(dir) {
  if (!dir) return null;
  const market = readJson(path.join(dir, '.claude-plugin', 'marketplace.json'));
  return {
    dir,
    name: market.name,
    plugins: (market.plugins ?? []).map((p) => ({ name: p.name, description: p.description ?? '', source: typeof p.source === 'string' ? path.join(dir, p.source) : null })),
  };
}

function existing(root) {
  const claude = path.join(root, '.claude');
  const count = (sub, test) => { try { return fs.readdirSync(path.join(claude, sub), { withFileTypes: true }).filter(test).length; } catch { return 0; } };
  const settings = readJson(path.join(claude, 'settings.json'));
  const local = readJson(path.join(claude, 'settings.local.json'));
  const registered = [settings, local].flatMap((s) => Object.values(s?.hooks ?? {}).flat().flatMap((g) => g.hooks ?? [])).length;
  const handMade = {
    agents: count('agents', (d) => d.isFile() && d.name.endsWith('.md')),
    skills: count('skills', (d) => (d.isDirectory() || d.isSymbolicLink()) && exists(path.join(claude, 'skills', d.name, 'SKILL.md'))),
    commands: count('commands', (d) => d.name.endsWith('.md') || d.isDirectory()),
    hooks: Math.max(registered, count('hooks', (d) => d.isFile())),
    rules: count('rules', (d) => d.isFile() && d.name.endsWith('.md')),
    workflows: count('workflows', (d) => d.isFile()),
  };
  return {
    claudeMd: exists(path.join(root, 'CLAUDE.md')) || exists(path.join(claude, 'CLAUDE.md')),
    agentsMd: exists(path.join(root, 'AGENTS.md')),
    localMd: exists(path.join(root, 'CLAUDE.local.md')),
    settings: settings !== undefined,
    localSettings: local !== undefined,
    mcpJson: exists(path.join(root, '.mcp.json')),
    enabledPlugins: Object.entries(settings?.enabledPlugins ?? {}).map(([id, on]) => ({ id, on })),
    handMade,
  };
}

function readmePurpose(root) {
  const text = readText(path.join(root, 'README.md'));
  if (!text) return undefined;
  const para = text.split(/\n\s*\n/).map((p) => p.trim()).find((p) => p && !/^(#|!\[|\[!|<|```|---|\|)/.test(p));
  if (!para) return undefined;
  const sentence = para.replace(/\s+/g, ' ').match(/^.+?[.!?](\s|$)/)?.[0].trim() ?? para.replace(/\s+/g, ' ');
  return sentence.length <= 200 ? sentence : undefined;
}

export function detect(root, { catalog: catalogArg } = {}) {
  root = path.resolve(root);
  if (!isDir(root)) throw new Error(`not a folder: ${root}`);
  const data = loadData('catalog.json');
  const stacks = detectStacks(root);
  const code = stacks.length > 0 || hasSource(root);
  const ctx = { stacks, code };
  const catalog = readCatalog(findCatalog(catalogArg, data.marketplace));
  const known = catalog ? new Set(catalog.plugins.map((p) => p.name)) : null;

  const recommended = [];
  const consider = [];
  for (const p of data.plugins) {
    if (known && !known.has(p.name)) continue;
    const strong = p.code ? evidence(root, { code: true }, ctx) : evidence(root, p.signals, ctx);
    const weak = evidence(root, p.hints, ctx);
    if (strong.length) recommended.push({ name: p.name, why: p.why, evidence: strong });
    else if (weak.length) consider.push({ name: p.name, why: p.why, evidence: weak });
    else if (p.code && !code && p.name === 'quality-guardrails') consider.push({ name: p.name, why: p.why, evidence: ['guards secrets in any repository'] });
  }
  const rated = new Set(data.plugins.map((p) => p.name));
  const unrated = catalog ? catalog.plugins.filter((p) => !rated.has(p.name) && p.name !== 'project-ai-setup').map((p) => ({ name: p.name, description: p.description })) : [];
  const mcp = data.mcp.map((s) => ({ name: s.name, how: s.how, evidence: evidence(root, s.when, ctx) })).filter((s) => s.evidence.length);
  const have = existing(root);
  const first = stacks.find((s) => s.dir === '.') ?? stacks[0];
  const pieces = have.handMade;

  return {
    root,
    name: path.basename(root),
    purpose: first?.description || readmePurpose(root) || null,
    git: exists(path.join(root, '.git')),
    code,
    stacks: stacks.map(({ hasDep, description, ...rest }) => rest),
    marketplace: catalog?.name ?? data.marketplace,
    catalog: catalog ? catalog.dir : null,
    plugins: { recommended, consider, unrated },
    lsp: stacks.map((s) => ({ stack: s.id, plugin: s.lsp })).filter((v, i, a) => a.findIndex((x) => x.plugin === v.plugin) === i),
    mcp,
    existing: have,
    migrate: pieces.agents + pieces.skills + pieces.commands + pieces.hooks + pieces.workflows > 0,
  };
}

export async function main(argv) {
  const args = parseArgs(argv, ['help']);
  if (args.help) { console.log('usage: ai-setup-detect [dir] [--catalog <marketplace dir>|none]'); return 0; }
  const facts = detect(args._[0] ?? process.cwd(), { catalog: args.catalog });
  console.log(JSON.stringify(facts, null, 2));
  return 0;
}
