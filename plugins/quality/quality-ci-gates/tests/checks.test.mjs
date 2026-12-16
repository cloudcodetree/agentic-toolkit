// gate-ratchet, gate-mutation, gate-licences and gate-run on throwaway repositories.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { git, put, repo, run } from './helpers.mjs';

const hasPython = spawnSync('python3', ['--version']).status === 0;
const tsPath = (() => { try { return createRequire(import.meta.url).resolve('typescript'); } catch { return null; } })();

test('ratchet: a pattern count is adopted, held, refused when it rises, and followed when it falls', () => {
  const config = { ratchets: [{ name: 'type-escapes', kind: 'pattern', pattern: 'as any', include: ['*.ts'] }] };
  const dir = repo({ config, files: { 'a.ts': 'x as any\ny as any\n', 'b.ts': 'clean\n' } });
  const first = run('gate-ratchet', [], { cwd: dir });
  assert.equal(first.code, 1);
  assert.match(first.out, /no baseline .*run gate-ratchet --write type-escapes once/);
  assert.equal(run('gate-ratchet', ['--write'], { cwd: dir }).code, 0);
  assert.match(readFileSync(path.join(dir, '.claude/ratchets/type-escapes.baseline'), 'utf8'), /^2\ta\.ts$/m);
  assert.equal(run('gate-ratchet', [], { cwd: dir }).code, 0);
  put(dir, 'b.ts', 'z as any\n');
  git(dir, 'add', '-A');
  const rose = run('gate-ratchet', [], { cwd: dir });
  assert.equal(rose.code, 1);
  assert.match(rose.out, /b\.ts: 1 matches, new/);
  const refused = run('gate-ratchet', ['--write'], { cwd: dir });
  assert.equal(refused.code, 1);
  assert.match(refused.out, /not written: a baseline only shrinks/);
  put(dir, 'b.ts', 'clean\n');
  put(dir, 'a.ts', 'x as any\n');
  const fell = run('gate-ratchet', [], { cwd: dir });
  assert.equal(fell.code, 1);
  assert.match(fell.out, /a\.ts: fell from 2 to 1: run gate-ratchet --write/);
  assert.equal(run('gate-ratchet', ['--write'], { cwd: dir }).code, 0);
  assert.equal(run('gate-ratchet', [], { cwd: dir }).code, 0);
});

test('ratchet: function length in Python is read with the ast module', { skip: !hasPython && 'python3 is not installed' }, () => {
  const body = (n) => Array.from({ length: n }, (_, i) => `    x${i} = ${i}`).join('\n');
  const config = { ratchets: [{ name: 'function-length', kind: 'function-length', limit: 5 }] };
  const dir = repo({ config, files: { 'm.py': `def short():\n    return 1\n\ndef long_one():\n${body(8)}\n\nclass K:\n    def long_one(self):\n${body(8).replace(/^/gm, '    ')}\n` } });
  assert.equal(run('gate-ratchet', ['--write'], { cwd: dir }).code, 0);
  const text = readFileSync(path.join(dir, '.claude/ratchets/function-length.baseline'), 'utf8');
  assert.match(text, /^9\tm\.py::long_one$/m);
  assert.match(text, /^9\tm\.py::long_one#2$/m);
  assert.ok(!text.includes('short'));
  put(dir, 'm.py', `def long_one():\n${body(10)}\n\nclass K:\n    def long_one(self):\n${body(8).replace(/^/gm, '    ')}\n`);
  const grew = run('gate-ratchet', [], { cwd: dir });
  assert.equal(grew.code, 1);
  assert.match(grew.out, /m\.py::long_one: rose from 9 to 11 lines/);
});

test('ratchet: function length in TypeScript needs the project\'s typescript, and says how to get it', () => {
  const config = { ratchets: [{ name: 'function-length', kind: 'function-length', limit: 3 }] };
  const dir = repo({ config, files: { 'a.ts': 'export function f() {\n  const a = 1;\n  const b = 2;\n  return a + b;\n}\n' } });
  const r = run('gate-ratchet', ['--write'], { cwd: dir });
  if (!tsPath) {
    assert.equal(r.code, 2);
    assert.match(r.out, /npm install --save-dev typescript/);
  }
});

test('ratchet: TypeScript functions, methods and arrow functions are measured', { skip: !tsPath && 'typescript is not installed where the tests run' }, async () => {
  const { longFunctionsTs } = await import('../bin/lib/gate-ratchet.mjs');
  const ts = createRequire(import.meta.url)('typescript');
  const src = 'function a() {\n1\n2\n3\n}\nconst b = () => {\n1\n2\n3\n};\nclass C { m() {\n1\n2\n3\n} }\nfunction a() {\n1\n2\n3\n}\n';
  assert.deepEqual(longFunctionsTs(ts, 'x.ts', src, 3).map(([n]) => n), ['a', 'b', 'm', 'a#2']);
});

const MODULE = 'export const clamp = (v) => Math.min(10, Math.max(0, v));\nexport const twice = (v) => v * 2;\n';
const TEST = (switches) => `import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// Mutation switches:
${switches}
const m = process.env.MATH_MUTATION;
const swaps = { upper: ['Math.min(10', 'Math.min(99'], dead: ['no such line', 'x'], twice: ['v * 2', 'v * 3'] };
let src = readFileSync(new URL('./math.mjs', import.meta.url), 'utf8');
if (m) {
  if (!swaps[m]) throw new Error('unknown MATH_MUTATION: ' + m);
  if (!src.includes(swaps[m][0])) throw new Error('mutation anchor not found: ' + m);
  src = src.replace(swaps[m][0], swaps[m][1]);
}
const { clamp } = await import('data:text/javascript,' + encodeURIComponent(src));
assert.equal(clamp(50), 10);
console.log('ok');
`;

test('mutation: a guarding switch passes; still green, dead anchor and undocumented names fail', () => {
  const good = repo({ files: { 'math.mjs': MODULE, 'test-math.mjs': TEST('//   MATH_MUTATION=upper   the upper bound is lost') } });
  const pass = run('gate-mutation', [], { cwd: good });
  assert.equal(pass.code, 0, pass.out);
  assert.match(pass.out, /PASS all 1 switch\(es\) in 1 test\(s\)/);

  const bad = repo({ files: { 'math.mjs': MODULE, 'test-math.mjs': TEST('//   MATH_MUTATION=twice  untested\n//   MATH_MUTATION=dead   anchor gone\n// OTHER_MUTATION is mentioned here') } });
  const fail = run('gate-mutation', [], { cwd: bad });
  assert.equal(fail.code, 1);
  assert.match(fail.out, /MATH_MUTATION=twice .*still green/);
  assert.match(fail.out, /MATH_MUTATION=dead .*dead anchor/);
  assert.match(fail.out, /names OTHER_MUTATION but documents no OTHER_MUTATION=value/);
});

test('mutation: --since runs only the tests a range could break; a shared file runs them all', () => {
  const dir = repo({ files: { 'math.mjs': MODULE, 'test-math.mjs': TEST('//   MATH_MUTATION=upper'), 'other.mjs': 'export {}\n', 'package-lock.json': '{}\n' } });
  const base = git(dir, 'rev-parse', 'HEAD');
  put(dir, 'other.mjs', 'export const y = 1;\n');
  git(dir, 'commit', '-q', '-am', 'unrelated');
  assert.match(run('gate-mutation', ['--since', `${base}..HEAD`], { cwd: dir }).out, /PASS 0 switch\(es\) in 0 of 1 test/);
  put(dir, 'math.mjs', `${MODULE}// touched\n`);
  git(dir, 'commit', '-q', '-am', 'math');
  assert.match(run('gate-mutation', ['--since', `${base}..HEAD`], { cwd: dir }).out, /PASS 1 switch\(es\) in 1 of 1 test/);
  const head = git(dir, 'rev-parse', 'HEAD');
  put(dir, 'package-lock.json', '{"v": 2}\n');
  git(dir, 'commit', '-q', '-am', 'lock');
  assert.match(run('gate-mutation', ['--since', `${head}..HEAD`], { cwd: dir }).out, /PASS 1 switch\(es\) in 1 of 1 test/);
  assert.equal(run('gate-mutation', ['--since', 'nosuch..HEAD'], { cwd: dir }).code, 2);
});

test('licences: the lockfile is judged, a missing licence is read from node_modules, notices go stale', () => {
  const lock = { lockfileVersion: 3, packages: { '': { name: 'app' }, 'node_modules/a': { version: '1.0.0', license: 'MIT' }, 'node_modules/b': { version: '1.0.0' } } };
  const dir = repo({ files: { 'package-lock.json': JSON.stringify(lock) } });
  put(dir, 'node_modules/b/package.json', JSON.stringify({ name: 'b', license: 'ISC' }));
  put(dir, 'node_modules/b/LICENSE', 'ISC License\n\nCopyright (c) 2020 Some Author\n\nPermission to use...\n');
  const ok = run('gate-licences', ['--write-notices', 'NOTICES.md'], { cwd: dir });
  assert.equal(ok.code, 0, ok.out);
  const notices = readFileSync(path.join(dir, 'NOTICES.md'), 'utf8');
  assert.match(notices, /## b 1\.0\.0\n\nLicence: ISC\nCopyright \(c\) 2020 Some Author/);
  assert.equal(run('gate-licences', ['--check-notices', 'NOTICES.md'], { cwd: dir }).code, 0);
  lock.packages['node_modules/c'] = { version: '3.0.0', license: 'AGPL-3.0-only' };
  writeFileSync(path.join(dir, 'package-lock.json'), JSON.stringify(lock));
  const bad = run('gate-licences', ['--check-notices', 'NOTICES.md'], { cwd: dir });
  assert.equal(bad.code, 1);
  assert.match(bad.out, /c@3\.0\.0: AGPL-3\.0-only is not on licences\.allow/);
  assert.match(bad.out, /NOTICES\.md does not match/);
});

test('run: every check runs, failures are named with their output, --from reads the settings', () => {
  const dir = repo({ config: { pre_push: { commands: ['true', 'echo boom && false'] } } });
  const r = run('gate-run', ['true', 'echo hidden', 'echo shown && exit 3'], { cwd: dir });
  assert.equal(r.code, 1);
  assert.match(r.out, /FAIL echo shown && exit 3\nshown/);
  assert.ok(!r.out.includes('hidden'));
  const from = run('gate-run', ['--from', 'pre_push.commands'], { cwd: dir });
  assert.equal(from.code, 1);
  assert.match(from.out, /FAIL 1 of 2: echo boom && false/);
  assert.equal(run('gate-run', ['--from', 'pre_commit.commands'], { cwd: dir }).code, 2, 'a key the settings do not set runs nothing, which is not a pass');
  assert.equal(run('gate-run', [], { cwd: dir }).code, 2);
});
