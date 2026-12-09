import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { checkLocales, extractCalls, findLiterals, placeholders } from '../bin/lib/i18n.mjs';
import { project, runBin, scratch } from './helpers.mjs';

const SETTINGS = '.claude/engineering-cross-platform-app.json';
const EN = {
  'Agree and continue': 'Agree and continue',
  'Playing {{title}}': 'Playing {{title}}',
  'Open the settings to choose a language': 'Open the settings to choose a language',
  '{{count}} files': { one: '{{count}} file', other: '{{count}} files' },
};

function locales(files) {
  return project(Object.fromEntries(Object.entries({ 'en/app.json': EN, ...files }).map(([k, v]) => [`locales/${k}`, v])));
}

test('placeholders are each name once, sorted', () => {
  assert.deepEqual(placeholders('{{b}} and {{a}} and {{b}}'), ['a', 'b']);
});

test('a faithful translation passes', () => {
  const root = locales({
    'de/app.json': {
      'Agree and continue': 'Zustimmen und weiter',
      'Playing {{title}}': '{{title}} läuft',
      '{{count}} files': { one: '{{count}} Datei', other: '{{count}} Dateien' },
    },
  });
  const { problems } = checkLocales(join(root, 'locales'));
  assert.deepEqual(problems, []);
  assert.match(checkLocales(join(root, 'locales'), { complete: true }).problems.join('\n'), /de\/app: 1 key\(s\) missing/);
});

test('changed placeholders, a stale key, a shape mismatch and invalid JSON fail', () => {
  const root = locales({
    'fr/app.json': {
      'Playing {{title}}': 'Lecture de {{titre}}',
      'Gone key': 'Clé disparue',
      'Agree and continue': { one: 'x', other: 'y' },
    },
    'es/app.json': '{ not json',
  });
  const problems = checkLocales(join(root, 'locales')).problems.join('\n');
  assert.match(problems, /fr\/app: "Playing \{\{title\}\}" has placeholders \[titre\]/);
  assert.match(problems, /"Gone key" is not an English key there/);
  assert.match(problems, /"Agree and continue" is a counted line where English has a line/);
  assert.match(problems, /es\/app\.json is not JSON/);
});

test('plural forms follow each language: Polish needs few and many', () => {
  const root = locales({ 'pl/app.json': { '{{count}} files': { one: '{{count}} plik', other: '{{count}} pliku' } } });
  const problems = checkLocales(join(root, 'locales')).problems.join('\n');
  assert.match(problems, /no "few" form, which pl needs/);
  assert.match(problems, /no "many" form, which pl needs/);
});

test('kept names, budgets, markup and a sentence left in English fail; a short same word is only flagged', () => {
  const root = locales({
    'de/app.json': {
      'Agree and continue': 'Agree',
      'Open the settings to choose a language': 'Open the settings to choose a language',
      'Playing {{title}}': '<b>{{title}}</b> läuft',
    },
  });
  const { problems, flags } = checkLocales(join(root, 'locales'), { keep: ['continue'], budgets: { 'Agree and continue': 3 } });
  const text = problems.join('\n');
  assert.match(text, /changes the kept name "continue"/);
  assert.match(text, /over its budget of 3/);
  assert.match(text, /adds markup/);
  assert.match(text, /left in English/);
  assert.deepEqual(flags.filter((f) => /same as English/.test(f)), []);
  const short = checkLocales(join(locales({ 'de/app.json': { 'Agree and continue': 'Agree and continue' } }), 'locales'));
  assert.match(short.problems.join('\n'), /left in English/);
});

test('overrides naming a dropped key or changing placeholders fail', () => {
  const root = locales({ 'de/app.json': {}, 'de/overrides.json': { 'Old line': 'Alt', 'Playing {{title}}': 'Spielt {{name}}' } });
  const problems = checkLocales(join(root, 'locales')).problems.join('\n');
  assert.match(problems, /overrides a key the code no longer asks for/);
  assert.match(problems, /de\/overrides: "Playing \{\{title\}\}" has placeholders \[name\]/);
});

test('extract reads literal t() and tn() keys, skips comments, and reports dynamic keys', () => {
  const source = "// t('In a comment')\nconst a = t('Agree and continue');\nconst b = tn(items.length, '{{count}} file', '{{count}} files');\nconst c = t(label);\nconst d = format('x');\nconst e = t(\"Don't stop\", { x });\n";
  const { entries, dynamic } = extractCalls(source);
  assert.deepEqual(entries.map((e) => e.key), ['Agree and continue', "Don't stop", '{{count}} files']);
  assert.equal(entries.find((e) => e.one).one, '{{count}} file');
  assert.deepEqual(dynamic, [4]);
});

test('extract writes the English, drops keys the code dropped from every language, and --check sees drift', () => {
  const root = project({
    [SETTINGS]: { i18n: { locales: 'locales', roots: [{ dir: 'src', namespace: 'app' }] } },
    'src/screen.ts': "export const x = () => [t('Agree and continue'), tn(n, '{{count}} file', '{{count}} files')];\n",
    'locales/de/app.json': { 'Agree and continue': 'Zustimmen und weiter', 'Old line': 'Alte Zeile' },
  });
  const check = runBin('xplat-i18n', ['extract', '--check'], { cwd: root });
  assert.equal(check.status, 1);
  assert.match(check.stderr, /"Agree and continue" missing/);
  const write = runBin('xplat-i18n', ['extract'], { cwd: root });
  assert.equal(write.status, 0, write.stderr);
  const en = JSON.parse(readFileSync(join(root, 'locales/en/app.json'), 'utf8'));
  assert.deepEqual(en, { 'Agree and continue': 'Agree and continue', '{{count}} files': { one: '{{count}} file', other: '{{count}} files' } });
  assert.deepEqual(JSON.parse(readFileSync(join(root, 'locales/de/app.json'), 'utf8')), { 'Agree and continue': 'Zustimmen und weiter' });
  assert.equal(runBin('xplat-i18n', ['extract', '--check'], { cwd: root }).status, 0);
  assert.equal(runBin('xplat-i18n', ['check'], { cwd: root }).status, 0);
  const complete = runBin('xplat-i18n', ['check', '--complete'], { cwd: root });
  assert.equal(complete.status, 1);
  assert.ok(existsSync(join(root, 'locales/en/app.json')));
});

test('extract refuses locales, a source or a namespace that leave the project, and symlinked targets', () => {
  const parent = scratch();
  const outside = project({ 'en/app.json': { keep: 'me' }, 'de/app.json': { 'Old line': 'Alte Zeile' } }, join(parent, 'outside'));
  const files = (i18n) => ({
    [SETTINGS]: { i18n: { roots: [{ dir: 'src', namespace: 'app' }], ...i18n } },
    'src/screen.ts': "export const x = () => t('Agree and continue');\n",
  });
  const before = () => [readFileSync(join(outside, 'en/app.json'), 'utf8'), readFileSync(join(outside, 'de/app.json'), 'utf8')];
  const untouched = before();
  const cases = [
    ['an escaping locales folder', project(files({ locales: '../outside' }), join(parent, 'p1'))],
    ['an absolute locales folder', project(files({ locales: outside }), join(parent, 'p2'))],
    ['an escaping source', project(files({ locales: 'locales', source: '../../outside/en' }), join(parent, 'p3'))],
    ['an escaping namespace', project({ ...files({ locales: 'locales' }), [SETTINGS]: { i18n: { locales: 'locales', roots: [{ dir: 'src', namespace: '../../../outside/en/app' }] } } }, join(parent, 'p4'))],
  ];
  const linked = project(files({ locales: 'locales' }), join(parent, 'p5'));
  symlinkSync(outside, join(linked, 'locales'));
  cases.push(['a symlinked locales folder', linked]);
  const tagLinked = project({ ...files({ locales: 'locales' }), 'locales/en/app.json': { 'Agree and continue': 'Agree and continue' } }, join(parent, 'p6'));
  symlinkSync(join(outside, 'de'), join(tagLinked, 'locales/de'));
  cases.push(['a symlinked language folder', tagLinked]);
  const fileLinked = project(files({ locales: 'locales' }), join(parent, 'p7'));
  mkdirSync(join(fileLinked, 'locales/en'), { recursive: true });
  symlinkSync(join(outside, 'en/app.json'), join(fileLinked, 'locales/en/app.json'));
  cases.push(['a symlinked English file', fileLinked]);
  for (const [what, root] of cases) {
    const result = runBin('xplat-i18n', ['extract'], { cwd: root });
    assert.equal(result.status, 2, `${what}: ${result.stdout}${result.stderr}`);
    assert.match(result.stderr, /outside the project|symlink|not a plain name/, what);
    assert.deepEqual(before(), untouched, `${what} changed a file outside the project`);
  }
});

test('literals: JSX text, user-facing props, sentences and spoken calls are found', () => {
  const source = [
    "import { View } from 'react-native';",
    'export function Screen({ busy }) {',
    "  announce('Saved to your library');",
    '  return (',
    '    <View accessibilityLabel="Close panel">',
    '      <Text>Welcome back</Text>',
    "      <Button title={busy ? 'Checking' : 'Save'} />",
    "      <Text>{t('Agree and continue')}</Text>",
    "      <Text testID=\"welcome-title\">{count}</Text>",
    '    </View>',
    '  );',
    '}',
    "const error = 'Could not reach the server';",
    "const slug = 'library-grid';",
    "console.log('Debug line with words');",
    "const fallback = value ?? 'Untitled';",
    "const brand = 'Example Pro'; // i18n-ignore",
  ].join('\n');
  const found = findLiterals(source, 'screen.tsx');
  const texts = found.map((f) => `${f.line}:${f.text}:${f.why}`);
  assert.ok(texts.includes('3:Saved to your library:said'), texts.join('\n'));
  assert.ok(texts.includes('5:Close panel:prop'));
  assert.ok(texts.includes('6:Welcome back:jsx-text'));
  assert.ok(texts.includes('13:Could not reach the server:sentence'));
  assert.ok(texts.includes('16:Untitled:fallback'));
  assert.ok(!texts.some((t) => /Agree and continue|library-grid|Debug line|welcome-title|Example Pro|react-native/.test(t)), texts.join('\n'));
});

test('literals: TypeScript generics and comparisons are not taken for JSX text, and the allowlist holds', () => {
  const source = "const [v, setV] = useState<string>('');\nif (a < b && c > d) go();\nconst unit = 'OUTPUT';\n";
  assert.deepEqual(findLiterals(source, 'hook.tsx'), []);
  assert.deepEqual(findLiterals("const x = 'Help Center';", 'a.ts', [/^Help Center$/]), []);
});

test('literals: the command counts, lists and blocks only with --strict', () => {
  const root = project({
    [SETTINGS]: { i18n: { locales: 'locales', roots: [{ dir: 'src', namespace: 'app' }] } },
    'src/a.tsx': 'export const A = () => <Text>Hello there</Text>;\n',
  });
  const count = runBin('xplat-i18n', ['literals'], { cwd: root });
  assert.equal(count.status, 0);
  assert.match(count.stdout, /1 bare literal/);
  const strict = runBin('xplat-i18n', ['literals', '--strict'], { cwd: root });
  assert.equal(strict.status, 1);
  assert.match(strict.stdout, /src\/a\.tsx:1  Hello there  \(jsx-text\)/);
});
