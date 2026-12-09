// The shell reader behind git-guard, path-guard and token-guard: what it finds in a command line.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { test } from 'node:test';
import { PLUGIN } from './harness.mjs';

function read(command) {
  const done = spawnSync('python3', ['-I', '-B', join(PLUGIN, 'hooks/lib/shellparse.py')], {
    input: command,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  assert.equal(done.status, 0, done.stderr);
  return JSON.parse(done.stdout);
}
const words = (command) => read(command).commands.map((item) => item.argv).filter((argv) => argv.length);

// [command, the simple commands a shell would run, as word lists]
const SPLITS = [
  ['git status', [['git', 'status']]],
  ['git add -A && git commit -m "a; b | c && d"', [['git', 'add', '-A'], ['git', 'commit', '-m', 'a; b | c && d']]],
  ['a; b | c & d || e\nf', [['a'], ['b'], ['c'], ['d'], ['e'], ['f']]],
  ["echo 'it''s' \"two words\" plain\\ word", [['echo', 'its', 'two words', 'plain word']]],
  ['FOO=1 BAR="x y" git log', [['git', 'log']]],
  ['sudo -u deploy env A=1 nice -n 5 timeout -s KILL 60 git fetch', [['git', 'fetch']]],
  ['command git status', [['git', 'status']]],
  ['command -v git', [['command', '-v', 'git']]],
  ['/usr/local/bin/git status', [['/usr/local/bin/git', 'status']]],
  ['bash -c "git status; git log"', [['bash', '-c', 'git status; git log'], ['git', 'status'], ['git', 'log']]],
  ["sh -euc 'git status'", [['sh', '-euc', 'git status'], ['git', 'status']]],
  ['bash script.sh -c ignored', [['bash', 'script.sh', '-c', 'ignored']]],
  ['eval git status', [['eval', 'git', 'status'], ['git', 'status']]],
  ['echo "$(git rev-parse HEAD)"', [['git', 'rev-parse', 'HEAD'], ['echo', '__GUARD_DYNAMIC__']]],
  ['echo `git rev-parse HEAD`', [['git', 'rev-parse', 'HEAD'], ['echo', '__GUARD_DYNAMIC__']]],
  ['diff <(git show a) <(git show b)', [['git', 'show', 'a'], ['git', 'show', 'b'], ['diff', '__GUARD_DYNAMIC__', '__GUARD_DYNAMIC__']]],
  ['echo "${NAME:-$(git config user.name)}"', [['git', 'config', 'user.name'], ['echo', '__GUARD_DYNAMIC__']]],
  ['sh <<EOF\ngit status\nEOF', [['sh'], ['git', 'status']]],
  ["cat <<'EOF' > notes.txt\ngit push -f origin main\nEOF", [['cat']]],
  ['cat <<EOF\nrun $(git status) now\nEOF', [['cat'], ['git', 'status']]],
  ["echo 'git status' | bash", [['echo', 'git status'], ['bash'], ['git', 'status']]],
  ["echo 'git status' | bash script.sh", [['echo', 'git status'], ['bash', 'script.sh']]],
  ["find . -name '*.orig' -exec rm -f {} +", [['find', '.', '-name', '*.orig', '-exec', 'rm', '-f', '{}', '+'], ['rm', '-f', '{}']]],
  ['ls | xargs -n 1 git add', [['ls'], ['git', 'add']]],
  ['if [ -f a ]; then git add a; else git rm a; fi', [['[', '-f', 'a', ']'], ['git', 'add', 'a'], ['git', 'rm', 'a']]],
  ['for f in a b; do git add "$f"; done', [['git', 'add', '$f']]],
  ['while read line; do echo "$line"; done < in.txt', [['read', 'line'], ['echo', '$line']]],
  ['{ git status; git diff; }', [['git', 'status'], ['git', 'diff']]],
  ['(cd sub && git status)', [['cd', 'sub'], ['git', 'status']]],
  ['f() { git status; }; f', [['f'], ['git', 'status'], ['f']]],
  ['git commit -m "fix" # git push -f origin main', [['git', 'commit', '-m', 'fix']]],
  ['echo a#b', [['echo', 'a#b']]],
  ['git log \\\n  --oneline', [['git', 'log', '--oneline']]],
  ["git push $'\\x2d\\x2dforce' origin main", [['git', 'push', '--force', 'origin', 'main']]],
  ['echo $((1 + 2)) $HOME', [['echo', '__GUARD_DYNAMIC__', '$HOME']]],
  ['echo "${HOME}/a" ${NAME:-x}', [['echo', '$HOME/a', '__GUARD_DYNAMIC__']]],
  ['echo "open quote ends with a backslash\\', [['echo', 'open quote ends with a backslash']]],
];

for (const [command, want] of SPLITS) {
  test(`shellparse reads: ${command.replace(/\s+/g, ' ').slice(0, 90)}`, () => {
    assert.deepEqual(words(command), want);
  });
}

test('shellparse takes redirects out of the words and keeps their targets', () => {
  const [first] = read('echo hi 2>&1 >> "out file.log" </dev/null extra').commands;
  assert.deepEqual(first.argv, ['echo', 'hi', 'extra']);
  assert.deepEqual(first.redirects, [['>>', 'out file.log'], ['<', '/dev/null']]);

  const [quoted] = read('echo "a > b" \'>\' c').commands;
  assert.deepEqual(quoted.argv, ['echo', 'a > b', '>', 'c']);
  assert.deepEqual(quoted.redirects, []);

  const [both] = read('make &> build.log').commands;
  assert.deepEqual(both.redirects, [['>', 'build.log']]);

  const [numbered] = read('echo v2>out.txt').commands;
  assert.deepEqual(numbered.argv, ['echo', 'v2']);
  assert.deepEqual(numbered.redirects, [['>', 'out.txt']]);
});

test('shellparse keeps the variables set in front of a command, wrappers included', () => {
  const [plain] = read('A=1 B="two words" git status').commands;
  assert.deepEqual(plain.assignments, ['A=1', 'B=two words']);
  const [wrapped] = read('env A=1 sudo B=2 git status').commands;
  assert.deepEqual(wrapped.argv, ['git', 'status']);
  assert.deepEqual(wrapped.assignments, ['A=1', 'B=2']);
});

test('shellparse follows cd, and forgets it at the end of a subshell', () => {
  const { commands } = read('cd a && git status; (cd b; git log); git diff; cd "$DIR"; git show');
  const dirs = Object.fromEntries(commands.filter((item) => item.argv[0] === 'git').map((item) => [item.argv[1], item.dirs]));
  assert.deepEqual(dirs, { status: ['a'], log: ['a', 'b'], diff: ['a'], show: ['a', null] });

  const piped = read('cd a | cat; git status').commands.find((item) => item.argv[0] === 'git');
  assert.deepEqual(piped.dirs, [], 'a cd inside a pipeline changes nothing after it');

  const inner = read('bash -c "cd a && git status"; git log').commands.filter((item) => item.argv[0] === 'git');
  assert.deepEqual(inner.map((item) => item.dirs), [['a'], []]);
});

test('shellparse keeps heredoc bodies and reads them only when a shell does', () => {
  const data = read("cat > msg.txt <<'EOF'\nit's (a) \"note\"; rm -rf /\nEOF\ngit status");
  assert.deepEqual(data.commands.map((item) => item.argv), [['cat'], ['git', 'status']]);
  assert.deepEqual(data.commands[0].heredocs, ['it\'s (a) "note"; rm -rf /']);
  assert.deepEqual(data.commands[0].redirects, [['>', 'msg.txt']]);

  const message = read('git commit -m "$(cat <<\'EOF\'\nfix: don\'t (break) things\n\nCo-authored-by: someone\nEOF\n)" && git push');
  assert.deepEqual(message.commands.map((item) => item.argv), [['cat'], ['git', 'commit', '-m', '__GUARD_DYNAMIC__'], ['git', 'push']]);

  const tabs = read('bash <<-EOF\n\tgit status\n\tEOF\necho after');
  assert.deepEqual(tabs.commands.map((item) => item.argv), [['bash'], ['git', 'status'], ['echo', 'after']]);
});

test('shellparse reports inline code it cannot follow', () => {
  assert.deepEqual(read('python3 -c "print(1)"').opaque, [['python', 'print(1)']]);
  assert.deepEqual(read("node -e 'run()' && perl -pe 's/a/b/' f").opaque, [['node', 'run()'], ['perl', 's/a/b/']]);
  assert.deepEqual(read("python3.12 - <<'PY'\nprint(1)\nPY").opaque, [['python', 'print(1)']]);
  assert.deepEqual(read('python3 script.py --count 3').opaque, []);
});

test('shellparse caps nesting and says so', () => {
  const deep = (levels) => 'echo '.concat('$(echo '.repeat(levels), 'x', ')'.repeat(levels));
  assert.equal(read(deep(5)).too_deep, false);
  assert.equal(read(deep(7)).too_deep, true);
  assert.equal(read('$('.repeat(3000)).too_deep, true, 'runaway nesting is refused, not crashed on');
});

test('shellparse reads long quoted text quickly and word for word', () => {
  const single = `it is "long" and has $(no command) in it; ${'x'.repeat(5000)}`;
  const first = read(`echo '${single}' && git status`);
  assert.deepEqual(first.commands.map((item) => item.argv), [['echo', single], ['git', 'status']]);

  const double = read(`echo "${'y'.repeat(3000)} \\"quoted\\" \\\\ \\n $(git log) end" tail`);
  assert.deepEqual(double.commands.map((item) => item.argv), [
    ['git', 'log'],
    ['echo', `${'y'.repeat(3000)} "quoted" \\ \\n __GUARD_DYNAMIC__ end`, 'tail'],
  ]);

  const script = `git push --force origin main # ${'z'.repeat(4000)}`;
  const inner = read(`bash -c '${script}'`);
  assert.deepEqual(inner.commands.map((item) => item.argv.slice(0, 5)), [['bash', '-c', script], ['git', 'push', '--force', 'origin', 'main']]);

  const started = Date.now();
  const big = read(`echo '${'w'.repeat(1024 * 1024)}'; git status`);
  assert.equal(big.commands[1].argv[0], 'git');
  assert.equal(big.too_long, false);
  assert.ok(Date.now() - started < 5000, 'a megabyte of quoted text is read in well under the hook timeout');
});

test('shellparse refuses more quoted words than it can read in time', () => {
  const many = read(`echo ${"'a' ".repeat(90000)}; git status`);
  assert.equal(many.too_long, true);
  const few = read(`echo ${"'a' ".repeat(900)}; git status`);
  assert.equal(few.too_long, false);
  assert.equal(few.commands[0].argv.length, 901);
});

test('shellparse survives input no shell would accept', () => {
  for (const command of ['', '   ', '"unclosed', "'unclosed", '$(unclosed', '`unclosed', '<<', '<<EOF', ')))', '&& ||', '> ', '${']) {
    const data = read(command);
    assert.ok(Array.isArray(data.commands), command);
  }
});
