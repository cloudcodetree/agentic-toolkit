// gate-doctor [--repo <dir>]
//
// Reports whether this checkout can run its gates, and installs nothing. One line per item:
//   git and node on PATH, node at or above the project's floor (package.json engines.node, .nvmrc,
//   .node-version, mise.toml or .tool-versions); the hooks folder (core.hooksPath), with a warning
//   when it is unset or is not .githooks, and each gate hook in it, executable; the settings file
//   readable; the claude CLI when the review is on, at
//   the version pinned in `doctor.claude_version_file` when one is named; each tool in
//   `doctor.tools` ({"cmd", "min", "why", "required"}) at or above its minimum.
// A version below a floor stops with what to fix, rather than failing three tools later.
// Exit 0 ready, 1 something required is missing.
import { spawnSync } from 'node:child_process';
import { accessSync, constants, existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { checkoutInfo, DEFAULTS, git, loadConfig, main, parseArgs, repoRoot } from './common.mjs';

/** The folder the set-up skill installs the gate hooks into. */
export const HOOKS_DIR = '.githooks';

const real = (p) => { try { return realpathSync(p); } catch { return path.resolve(p); } };

/** Whether `dir` is this checkout's gate hooks folder, or the main checkout's when this is a worktree. */
export function isGateHooks(repo, dir) {
  const homes = [path.join(repo, HOOKS_DIR)];
  try { homes.push(path.join(checkoutInfo(repo).mainCheckout, HOOKS_DIR)); } catch { /* no main checkout to name */ }
  return homes.some((h) => real(h) === real(dir));
}

/** Dotted versions compared part by part, so 3.9 < 3.10. */
export function atLeast(have, want) {
  const a = String(have).split('.').map((n) => parseInt(n, 10) || 0);
  const b = String(want).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  }
  return true;
}

const versionOf = (cmd) => {
  const done = spawnSync(cmd, ['--version'], { encoding: 'utf8' });
  if (done.error) return null;
  return /\d+(\.\d+)+|\d+/.exec(`${done.stdout}${done.stderr}`)?.[0] ?? '';
};

/** The project's Node floor and where it was read, or null. */
export function nodeFloor(repo) {
  const read = (f) => (existsSync(path.join(repo, f)) ? readFileSync(path.join(repo, f), 'utf8') : null);
  const pkg = read('package.json');
  if (pkg) {
    try { const e = JSON.parse(pkg).engines?.node; const m = e && /(\d+(\.\d+)*)/.exec(e); if (m) return { min: m[1], from: 'package.json engines.node' }; } catch { /* unreadable: next source */ }
  }
  for (const f of ['.nvmrc', '.node-version']) {
    const t = read(f); const m = t && /(\d+(\.\d+)*)/.exec(t);
    if (m) return { min: m[1], from: f };
  }
  const mise = read('mise.toml'); const mm = mise && /^\s*node\s*=\s*["']?(\d+(\.\d+)*)/m.exec(mise);
  if (mm) return { min: mm[1], from: 'mise.toml' };
  const tv = read('.tool-versions'); const tm = tv && /^\s*nodejs\s+(\d+(\.\d+)*)/m.exec(tv);
  if (tm) return { min: tm[1], from: '.tool-versions' };
  return null;
}

export const cli = (argv) => main('gate-doctor', () => {
  const { flags } = parseArgs(argv, ['repo']);
  const repo = repoRoot(flags.repo ?? process.cwd());
  if (!repo) throw new Error('not in a git checkout');
  let missing = 0;
  const ok = (t) => process.stdout.write(`[doctor] ok       ${t}\n`);
  const warn = (t) => process.stdout.write(`[doctor] warn     ${t}\n`);
  const need = (t) => { process.stdout.write(`[doctor] MISSING  ${t}\n`); missing = 1; };
  let config;
  let unreadable = '';
  try { config = loadConfig(repo); } catch (error) { config = { ...structuredClone(DEFAULTS), _file: null }; unreadable = error.message; }

  const gitV = versionOf('git');
  if (gitV === null) need('git is not on PATH'); else ok(`git ${gitV}`);
  const floor = nodeFloor(repo);
  const nodeV = process.versions.node;
  if (floor && !atLeast(nodeV, floor.min)) need(`node ${nodeV} is below ${floor.min} (${floor.from})`);
  else ok(`node ${nodeV}${floor ? ` (floor ${floor.min}, ${floor.from})` : ''}`);

  const hooksPath = git(repo, ['config', '--get', 'core.hooksPath']).out.trim();
  if (!hooksPath) warn('core.hooksPath is not set, so the gate hooks do not run: use the set-up-ci-gates skill, or git config core.hooksPath .githooks');
  else {
    const dir = path.resolve(repo, hooksPath);
    if (!isGateHooks(repo, dir)) {
      warn(`core.hooksPath is ${hooksPath}, not ${HOOKS_DIR}, where the set-up-ci-gates skill puts the gate hooks: they run only if the hooks there call them (git config core.hooksPath ${HOOKS_DIR})`);
    }
    for (const hook of ['pre-commit', 'commit-msg', 'pre-push']) {
      const at = path.join(dir, hook);
      try { accessSync(at, constants.X_OK); ok(`${hooksPath}/${hook}`); } catch { need(`${hooksPath}/${hook} is missing or not executable (chmod +x)`); }
    }
  }
  if (unreadable) need(`settings: ${unreadable}`);
  else ok(config._file ? `settings: ${path.relative(repo, config._file)}` : 'settings: none, the defaults apply');

  if (config.review.enabled) {
    const claudeV = versionOf('claude');
    if (claudeV === null) need('the claude CLI is not on PATH, and the push gate reviews with it (or set review.enabled to false)');
    else {
      const pinFile = config.doctor.claude_version_file && path.join(repo, config.doctor.claude_version_file);
      const pin = pinFile && existsSync(pinFile) ? readFileSync(pinFile, 'utf8').trim() : '';
      if (pin && pin !== claudeV) warn(`claude ${claudeV}, but ${config.doctor.claude_version_file} pins ${pin}`);
      else ok(`claude ${claudeV}${pin ? ' (pinned)' : ''}`);
    }
  }
  for (const tool of config.doctor.tools) {
    const v = versionOf(tool.cmd);
    const why = tool.why ? ` (${tool.why})` : '';
    const report = tool.required === false ? warn : need;
    if (v === null) report(`${tool.cmd} is not on PATH${why}`);
    else if (tool.min && !atLeast(v, tool.min)) report(`${tool.cmd} ${v} is below ${tool.min}${why}`);
    else ok(`${tool.cmd} ${v}`);
  }
  return missing;
});
