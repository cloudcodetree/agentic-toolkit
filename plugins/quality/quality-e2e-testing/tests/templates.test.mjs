// The set-up skill's copy-in script, and the templates it copies: once copied into an empty
// folder they load, read and answer as the README says.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { Script } from 'node:vm';
import { loadConfig } from '../bin/lib/config.mjs';
import { readScenario } from '../bin/lib/scenario.mjs';
import { apply, plan, targetPath } from '../skills/set-up-e2e/scripts/copy-templates.mjs';
import { BIN, PLUGIN, runBin, tempDir, writeTree } from './helpers.mjs';

const SCRIPT = join(PLUGIN, 'skills/set-up-e2e/scripts/copy-templates.mjs');

test('dot- segments become dot names', () => {
  assert.equal(targetPath('dot-github/workflows/e2e.yml'), '.github/workflows/e2e.yml');
  assert.equal(targetPath('e2e/dot-gitignore'), 'e2e/.gitignore');
  assert.equal(targetPath('e2e/scenarios/home.json'), 'e2e/scenarios/home.json');
});

test('copying never overwrites: it keeps, or writes beside with --beside', () => {
  const project = writeTree(tempDir(), { 'e2e/judge-rules.md': 'my rules\n' });
  const steps = plan(project);
  assert.equal(steps.find(s => s.to === 'e2e/judge-rules.md').action, 'keep');
  apply(project, steps);
  assert.equal(readFileSync(join(project, 'e2e/judge-rules.md'), 'utf8'), 'my rules\n');
  assert.ok(existsSync(join(project, '.claude/quality-e2e-testing.json')));
  const again = spawnSync(process.execPath, [SCRIPT, '--to', project, '--beside'], { encoding: 'utf8' });
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stdout, /wrote beside\s+e2e\/judge-rules.md.new/);
  assert.equal(readFileSync(join(project, 'e2e/judge-rules.md'), 'utf8'), 'my rules\n');
  writeFileSync(join(project, 'e2e/judge-rules.md.new'), 'my half-done merge\n');
  const third = spawnSync(process.execPath, [SCRIPT, '--to', project, '--beside'], { encoding: 'utf8' });
  assert.equal(third.status, 0, third.stderr);
  assert.match(third.stdout, /kept \(exists\)\s+e2e\/judge-rules.md.new/);
  assert.equal(readFileSync(join(project, 'e2e/judge-rules.md.new'), 'utf8'), 'my half-done merge\n', 'a .new file is never overwritten');
});

test('a dry run writes nothing, and --no-ci leaves the workflow out', () => {
  const project = tempDir();
  const dry = spawnSync(process.execPath, [SCRIPT, '--to', project, '--dry-run', '--no-ci'], { encoding: 'utf8' });
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /would create\s+\.claude\/quality-e2e-testing.json/);
  assert.doesNotMatch(dry.stdout, /workflows/);
  assert.deepEqual(readdirSync(project), []);
});

test('the copied templates load, read and answer', async () => {
  const project = writeTree(tempDir(), { 'package.json': '{}' });
  apply(project, plan(project));
  const config = loadConfig(project, {});
  assert.equal(config.configFound, true);
  assert.deepEqual(Object.keys(config.targets), ['local']);
  for (const file of readdirSync(config.scenarioDir)) {
    const read = readScenario(readFileSync(join(config.scenarioDir, file), 'utf8'), file, { sizes: Object.keys(config.sizes), targets: Object.keys(config.targets) });
    assert.equal(read.ok, true, `${file}: ${read.why}`);
  }
  assert.equal(readFileSync(join(project, 'e2e/.gitignore'), 'utf8'), 'out/\n');
  const standin = await import(pathToFileURL(config.inE2e(config.standin)).href);
  assert.ok(standin.HOSTS.length > 0);
  const url = `https://${standin.HOSTS[0]}/v1/status`;
  assert.equal(standin.answer({ method: 'GET', url }).status, 200);
  assert.equal(standin.answer({ method: 'GET', url }, { fail: 'status' }).status, 500);
  const seen = new Set();
  assert.equal(standin.answer({ method: 'GET', url }, { fail: 'status-once' }, seen).status, 500);
  assert.equal(standin.answer({ method: 'GET', url }, { fail: 'status-once' }, seen).status, 200);
  assert.deepEqual(standin.answer({ method: 'GET', url: `https://${standin.HOSTS[0]}/v2/other` }), { gap: `https://${standin.HOSTS[0]}/v2/other` });
  for (const path of config.initScripts) assert.doesNotThrow(() => new Script(readFileSync(config.inE2e(path), 'utf8')), path);
  const listed = runBin('e2e-select', [], { cwd: project, env: { E2E_ALL: '1' } });
  assert.match(listed.stdout, /home/);
});

test('the workflow calls only commands the plugin ships, and the CI cap holds', () => {
  const workflow = readFileSync(join(PLUGIN, 'templates/dot-github/workflows/e2e.yml'), 'utf8');
  const shipped = readdirSync(BIN).filter(f => f.startsWith('e2e-'));
  const called = [...workflow.matchAll(/^\s*(?:run: )?(e2e-[a-z]+)\b/gm)].map(m => m[1]);
  assert.deepEqual([...new Set(called)].sort(), ['e2e-issues', 'e2e-judge', 'e2e-report', 'e2e-run', 'e2e-select']);
  for (const name of called) assert.ok(shipped.includes(name), `${name} is not in bin/`);
  assert.match(workflow, /timeout-minutes: 45/);
});

// Security review: the job holds the judge's token and issues: write, so what it runs is pinned.
const WORKFLOW = join(PLUGIN, 'templates/dot-github/workflows/e2e.yml');

/** The shell text of the step named `name`, read from the workflow. */
function stepScript(name) {
  const lines = readFileSync(WORKFLOW, 'utf8').split('\n');
  const at = lines.findIndex(line => line.trim() === `- name: ${name}`);
  assert.ok(at >= 0, `step "${name}" exists`);
  const start = lines.findIndex((line, i) => i > at && /^\s+run: \|\s*$/.test(line));
  const body = [];
  for (const line of lines.slice(start + 1)) {
    if (line.trim() !== '' && !line.startsWith('          ')) break;
    body.push(line.slice(10));
  }
  return body.join('\n');
}

test('the workflow does not keep the checkout token and pins every action by full commit SHA', () => {
  const workflow = readFileSync(WORKFLOW, 'utf8');
  assert.match(workflow, /uses: actions\/checkout@[^\n]*\n\s+with:\n\s+persist-credentials: false/);
  const uses = [...workflow.matchAll(/^\s*-?\s*uses:\s*(\S+)(.*)$/gm)];
  assert.ok(uses.length >= 3);
  for (const [, ref, rest] of uses) {
    assert.match(ref, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/, `${ref} is pinned by a full commit SHA`);
    assert.match(rest, /^\s+# v\d+\.\d+\.\d+$/, `${ref} names its version in a trailing comment`);
  }
});

test('the plugin is fetched at a commit from E2E_PLUGIN_REF, never the default branch', () => {
  const workflow = readFileSync(WORKFLOW, 'utf8');
  assert.match(workflow, /E2E_PLUGIN_REF: \$\{\{ vars\.E2E_PLUGIN_REF \}\}/);
  assert.doesNotMatch(workflow, /git clone/);
});

function fetchStep(env) {
  const root = tempDir('e2e-ci-');
  const git = (cwd, ...args) => spawnSync('git', args, { cwd, encoding: 'utf8' });
  const origin = join(root, 'origin');
  writeTree(origin, { 'plugins/quality/quality-e2e-testing/bin/e2e-run': 'x\n' });
  git(origin, 'init', '-q');
  git(origin, '-c', 'user.name=t', '-c', 'user.email=t@example.test', 'add', '.');
  git(origin, '-c', 'user.name=t', '-c', 'user.email=t@example.test', 'commit', '-q', '-m', 'one');
  const sha = git(origin, 'rev-parse', 'HEAD').stdout.trim();
  writeTree(root, { 'temp/.keep': '', 'path': '' });
  const run = spawnSync('bash', ['-c', stepScript('Fetch the e2e scripts')], {
    encoding: 'utf8',
    env: { ...process.env, RUNNER_TEMP: join(root, 'temp'), GITHUB_PATH: join(root, 'path'), E2E_PLUGIN_REPO: origin, E2E_PLUGIN_PATH: 'plugins/quality/quality-e2e-testing', ...env(sha) },
  });
  return { run, root, sha, pathFile: readFileSync(join(root, 'path'), 'utf8') };
}

test('the fetch step fails with a clear message when E2E_PLUGIN_REF is missing, or is not a full commit SHA', { skip: spawnSync('git', ['--version']).error ? 'git not installed' : false }, () => {
  for (const ref of ['', 'main', 'abc123']) {
    const { run, pathFile } = fetchStep(() => ({ E2E_PLUGIN_REF: ref }));
    assert.notEqual(run.status, 0, `ref "${ref}" must fail`);
    assert.match(run.stderr, /E2E_PLUGIN_REF/);
    assert.equal(pathFile, '', 'nothing is put on the PATH');
  }
});

test('the fetch step checks out exactly the pinned commit and puts its bin on the PATH', { skip: spawnSync('git', ['--version']).error ? 'git not installed' : false }, () => {
  const { run, root, sha, pathFile } = fetchStep(commit => ({ E2E_PLUGIN_REF: commit }));
  assert.equal(run.status, 0, run.stderr);
  assert.equal(spawnSync('git', ['rev-parse', 'HEAD'], { cwd: join(root, 'temp/e2e-plugin'), encoding: 'utf8' }).stdout.trim(), sha);
  assert.match(pathFile, /e2e-plugin\/plugins\/quality\/quality-e2e-testing\/bin\n$/);
});
