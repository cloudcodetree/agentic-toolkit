import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { bash, cases, cleanEnv, git, hook, project, put } from './harness.mjs';

// Throwaway repositories: one on main, one on a work branch, one whose work branch pushes to main.
const main = project({ repo: true });
const work = project({ repo: true });
git(work, 'switch', '-q', '-c', 'work');
const tracking = project({ repo: true });
git(tracking, 'switch', '-q', '-c', 'work');
git(tracking, 'config', 'branch.work.remote', 'origin');
git(tracking, 'config', 'branch.work.merge', 'refs/heads/main');
const plain = project();

// A repository with files staged for the next commit.
function staged(files, settings) {
  const dir = project({ repo: true, settings });
  for (const [name, content] of Object.entries(files)) put(dir, name, content);
  git(dir, 'add', '-f', '--', ...Object.keys(files));
  return dir;
}

const accessKey = ['AKIA', 'Q7RT2MNB5VXL9DKW'].join('');
const nested = (levels, inner) => 'echo '.concat('$(echo '.repeat(levels), inner, ')'.repeat(levels));

// ---- force-push and remote branch deletion, from a work branch ----
cases('git-guard', { dir: work }, [
  ['block', 'git push --force origin main'],
  ['block', 'git push -f origin main'],
  ['block', 'git push -uf origin master'],
  ['block', 'git push --force-with-lease origin main'],
  ['block', 'git push --force-with-lease=main:abc123 origin main'],
  ['block', 'git push origin +main'],
  ['block', 'git push -f origin HEAD:main'],
  ['block', 'git push -f origin work:refs/heads/main'],
  ['block', 'git push --force --all origin'],
  ['block', 'git push --mirror origin'],
  ['block', 'git push origin --delete main'],
  ['block', 'git push origin :main'],
  ['block', 'git   push   --force   origin   main'],
  ['block', '/usr/bin/git push --force origin main'],
  ['block', 'GIT push --force origin main'],
  ['block', "git push $'--force' origin main"],
  ['block', 'git push --fo""rce origin main'],
  ['block', "g'i't push --force origin main"],
  ['block', 'g\\it push --force origin main'],
  ['block', "$'\\x67it' push --force origin main"],
  ['block', 'sudo -n git push --force origin main'],
  ['block', 'env GIT_TRACE=1 timeout 60 git push -f origin main'],
  ['block', 'nohup nice -n 5 git push -f origin main &'],
  ['block', 'npx -y some-wrapper git push --force origin main'],
  ['block', 'bash -c "git push --force origin main"'],
  ['block', "sh -lc 'cd . && git push -f origin main'"],
  ['block', 'eval "git push --force origin main"'],
  ['block', 'echo "result: $(git push --force origin main)"'],
  ['block', 'echo `git push -f origin main`'],
  ['block', 'bash <<EOF\ngit push -f origin main\nEOF'],
  ['block', "echo 'git push -f origin main' | sh"],
  ['block', 'cat <<EOF | bash\ngit push -f origin main\nEOF'],
  ['block', 'git fetch origin && git push --force origin main'],
  ['block', 'git status; git log -1 | cat; git push -f origin main'],
  ['block', 'if true; then git push -f origin main; fi'],
  ['block', 'git push --force origin "$BRANCH"'],
  ['block', 'for b in main dev; do git push -f origin $b; done'],
  ['block', 'echo main | xargs git push --force origin'],
  ['block', "find . -maxdepth 0 -exec git push -f origin main \\;"],
  ['block', `git -C ${main} push --force`],
  ['block', `cd ${main} && git push -f`],
  ['block', `(cd ${main}; git push -f origin HEAD)`],
  ['block', 'g=git; $g push --force origin main'],
  ['block', '"$(command -v git)" push -f origin main'],
  ['block', '$SUDO git push -f origin main'],
  ['block', "git push --force origin 'refs/heads/*:refs/heads/*'"],
  ['block', "git push origin '+refs/heads/*:refs/heads/*'"],
  ['block', 'git push --force origin ma{in,ster}'],
  ['block', 'git push --mir origin'],
  ['block', 'git push --force-with-l origin main'],
  ['block', 'git push --del origin main'],
  ['block', "python3 -c \"import os; os.system('git push --force origin main')\""],
  ['block', "python3 - <<'PY'\nimport subprocess\nsubprocess.run(['git', 'push', '-f', 'origin', 'main'])\nPY"],
  ['block', nested(7, 'git status')],
  ['block', `echo '${'x'.repeat(300000)}' && git push -f origin main`],
  ['block', `echo ${"'a' ".repeat(90000)}; git status`],

  ['allow', 'git push --force origin feature/login'],
  ['allow', 'git push --force-with-lease origin work'],
  ['allow', 'git push -f'],
  ['allow', 'git push -f origin HEAD'],
  ['allow', 'git push origin main'],
  ['allow', 'git push -u origin work'],
  ['allow', 'git push --force --dry-run origin main'],
  ['allow', 'git push -f --tags origin'],
  ['allow', 'git push origin --delete old-branch'],
  ['allow', 'git push origin "$BRANCH"'],
  ['allow', 'git push -f origin maintenance'],
  ['allow', 'echo "git push --force origin main"'],
  ['allow', 'echo git push --force origin main'],
  ['allow', 'grep -rn "git push --force origin main" docs/'],
  ['allow', 'git commit --allow-empty -m "docs: never run git push --force origin main"'],
  ['allow', 'git log --oneline -n 5'],
  ['allow', 'git status && git diff --stat'],
  ['allow', `(cd ${main}; git status); git push -f`],
  ['allow', "git push origin 'refs/heads/*:refs/heads/*'"],
  ['allow', '"$PYTHON" -m pytest -n 4 tests/test_git.py'],
  ['allow', '$TOOL push --verbose'],
  ['allow', '"$CONTAINER_TOOL" push --force registry.internal.corp/app main'],
  ['allow', 'git push --force origin tag v1.2.0'],
  ['allow', 'git push -of origin main'],
  ['allow', "python3 -c \"print('git status is clean on main')\""],
  ['allow', nested(3, 'git status')],
  ['allow', `echo '${'x'.repeat(300000)}' && git status`],
  ['allow', 'ls -la'],
]);

// ---- the same rule when the session sits on the protected branch ----
cases('git-guard', { dir: main }, [
  ['block', 'git push -f'],
  ['block', 'git push --force origin'],
  ['block', 'git push -f origin HEAD'],
  ['allow', 'git push'],
  ['allow', `git -C ${work} push -f`],
  ['allow', `cd ${work} && git push -f origin HEAD`],
]);

cases('git-guard', { dir: tracking }, [
  ['block', 'git push -f'],
  ['allow', 'git push -f origin work'],
]);

const patterns = project({ repo: true, settings: { protected_branches: ['trunk', 'release/*'] } });
cases('git-guard', { dir: patterns }, [
  ['block', 'git push -f origin release/1.2'],
  ['block', 'git push -f origin trunk'],
  ['allow', 'git push -f origin master'],
]);

// ---- skipping the project's own checks ----
cases('git-guard', { dir: work }, [
  ['block', 'git commit --no-verify -m "wip"'],
  ['block', 'git commit -n -m "wip"'],
  ['block', 'git commit -anm "wip"'],
  ['block', 'git commit -m "wip" -n'],
  ['block', 'git push --no-verify origin work'],
  ['block', 'git merge --no-verify topic'],
  ['block', 'git commit --no-veri -m "wip"'],
  ['block', 'git merge --no-veri topic'],
  ['block', 'git -c core.hooksPath=/dev/null commit -m "wip"'],
  ['block', 'git --config-env=core.hooksPath=EMPTY commit -m "wip"'],
  ['block', 'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/dev/null git commit -m "wip"'],
  ['block', 'env GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/dev/null git commit -m "wip"'],
  ['block', "bash -c 'git commit -n -m wip'"],
  ['block', 'git add -A && git commit --no-verify -m "wip"'],
  ['block', "python3 -c \"import subprocess; subprocess.run('git commit --no-verify -m x', shell=True)\""],

  ['allow', 'git commit --allow-empty -m "explain why --no-verify is banned"'],
  ['allow', 'git commit --allow-empty --no-edit -m "not the same flag"'],
  ['allow', 'GIT_TRACE=1 git commit --allow-empty -m "another variable"'],
  ['allow', 'git commit --allow-empty -m n'],
  ['allow', 'git commit --allow-empty -mn'],
  ['allow', 'git commit --allow-empty -m "-n"'],
  ['allow', 'git push -n origin main'],
  ['allow', 'git merge -n topic'],
  ['allow', 'git log --grep=--no-verify'],
]);

// ---- what goes into a commit ----
const withEnv = staged({ '.env': 'PORT=3000\n' });
const withKey = staged({ 'deploy/id_rsa': 'not really a key\n', 'src/app.js': 'ok\n' });
const withCert = staged({ 'certs/server.key': 'not really a key\n' });
const withTemplate = staged({ '.env.example': 'PORT=3000\n', 'src/app.js': 'ok\n' });
const namesOff = staged({ '.env': 'PORT=3000\n' }, { git_guard: { secret_files: [] } });
const tracked = project({ repo: true });
put(tracked, '.env', 'PORT=3000\n');
git(tracked, 'add', '-f', '.env');
git(tracked, 'commit', '-q', '-m', 'track it');
put(tracked, '.env', 'PORT=4000\n');

cases('git-guard', () => ({ dir: withEnv }), [
  ['block', 'git commit -m "add config"'],
  ['block', 'git commit -qm "add config"'],
  ['block', `git -C ${withEnv} commit -m "add config"`],
  ['allow', 'git commit --dry-run -m "add config"'],
  ['allow', 'git status'],
]);
const pemHead = ['-----BEGIN', 'EC', 'PRIVATE', 'KEY-----'].join(' ');
const withPrivatePem = staged({ 'certs/server.pem': `${pemHead}\nMHcCAQEEIBkg4LVWM9nuwNSk3yByxZpYRTBnVJk5a8Kd02LmQx7Zp4Rt9Vb3oAoGCCqGSM49\n` });
const withPublicPem = staged({ 'certs/ca.pem': '-----BEGIN CERTIFICATE-----\nMIIBkTCB+wIJAKHBfpegPjMCMA0GCSqGSIb3DQEBCwUAMBExDzANBgNVBAMMBnRl\n-----END CERTIFICATE-----\n' });
const withExamples = staged({ '.env.local.example': 'PORT=3000\n', 'deploy/id_rsa.example': 'put your key here\n' });
cases('git-guard', { dir: withPrivatePem }, [['block', 'git commit -m "add a pem file that holds a private key"']]);
cases('git-guard', { dir: withPublicPem }, [['allow', 'git commit -m "add a pem file that holds a public certificate"']]);
cases('git-guard', { dir: withExamples }, [['allow', 'git commit -m "add example files"']]);
cases('git-guard', { dir: withKey }, [['block', 'git commit -m "add deploy key"']]);
cases('git-guard', { dir: withCert }, [['block', 'git commit -m "add cert"']]);
cases('git-guard', { dir: withTemplate }, [['allow', 'git commit -m "add template"']]);
cases('git-guard', { dir: namesOff }, [['allow', 'git commit -m "add config"']]);
cases('git-guard', { dir: tracked }, [
  ['block', 'git commit -am "bump port"'],
  ['block', 'git commit -m "bump port" .env'],
  ['block', 'git commit -m "bump port" -- .env'],
  ['block', 'git commit --all -m "bump port"'],
  ['block', 'git commit --pathspec-from-file=paths.txt -m "bump port"'],
  ['allow', 'git commit --allow-empty -m "nothing staged"'],
]);
cases('git-guard', { dir: plain }, [
  ['allow', 'git commit -m "not a repository"'],
  ['allow', 'git push -f'],
]);

const megabyte = 'x'.repeat(1024 * 1024);
const big = staged({ 'data/big.bin': megabyte.repeat(2) }, { git_guard: { max_file_mb: 1 } });
const small = staged({ 'data/small.bin': 'x'.repeat(4096) }, { git_guard: { max_file_mb: 1 } });
const sizeOff = staged({ 'data/big.bin': megabyte.repeat(2) }, { git_guard: { max_file_mb: 0 } });
const overDefault = staged({ 'data/dump.sql': megabyte.repeat(11) });
cases('git-guard', { dir: big }, [['block', 'git commit -m "add data"']]);
cases('git-guard', { dir: small }, [['allow', 'git commit -m "add data"']]);
cases('git-guard', { dir: sizeOff }, [['allow', 'git commit -m "add data"']]);
cases('git-guard', { dir: overDefault }, [['block', 'git commit -m "add dump"']]);

const leak = { 'src/config.js': `const a = 1;\nconst id = "${accessKey}";\n` };
const leaking = staged(leak);
const leakAllowed = staged(leak, { secrets_guard: { allow_paths: ['src/config.js'] } });
const leakScanOff = staged(leak, { git_guard: { scan_staged_content: false } });
const clean = staged({ 'src/config.js': 'const id = process.env.ACCESS_KEY_ID;\n' });
const unstagedLeak = project({ repo: true });
put(unstagedLeak, 'README.md', `start\nkey ${accessKey}\n`);
cases('git-guard', { dir: leaking }, [['block', 'git commit -m "add config"']]);
cases('git-guard', { dir: leakAllowed }, [['allow', 'git commit -m "add fixture"']]);
cases('git-guard', { dir: leakScanOff }, [['allow', 'git commit -m "add config"']]);
cases('git-guard', { dir: clean }, [['allow', 'git commit -m "add config"']]);
cases('git-guard', { dir: unstagedLeak }, [
  ['block', 'git commit -am "update readme"'],
  ['block', 'git commit -m "update readme" README.md'],
  ['allow', 'git commit --allow-empty -m "readme is not staged"'],
]);

// ---- `git add` and `git commit` in one command line: nothing is staged yet when the hook runs ----
const unadded = project({ repo: true });
put(unadded, '.gitignore', 'local.key\n');
git(unadded, 'add', '.gitignore');
git(unadded, 'commit', '-q', '-m', 'ignore');
put(unadded, '.env', 'PORT=3000\n');
put(unadded, 'local.key', 'not really a key\n');
put(unadded, 'src/app.js', 'ok\n');
put(unadded, 'README.md', 'start\nmore\n');
cases('git-guard', { dir: unadded }, [
  ['block', 'git add -A && git commit -m "everything"'],
  ['block', 'git add . && git commit -m "everything"'],
  ['block', 'git add --all; git commit -m "everything"'],
  ['block', 'git add .env && git commit -m "config"'],
  ['block', 'git add src/app.js .env\ngit commit -m "config"'],
  ['block', 'git add -f local.key && git commit -m "key"'],
  ['block', 'git add missing/.env && git commit -m "a file made earlier in the same command"'],
  ['block', `git -C ${unadded} add -A && git -C ${unadded} commit -m "everything"`],
  ['block', 'git add "$FILES" && git commit -m "unreadable paths"'],
  ['allow', 'git add src/app.js && git commit -m "one file"'],
  ['allow', 'git add src README.md && git commit -m "two paths"'],
  ['allow', 'git add -u && git commit -m "tracked files only"'],
  ['block', 'git add local.key src && git commit -m "a secret-bearing file is named, ignored or not"'],
  ['allow', 'git add src && git commit -m "the ignored key file is not added"'],
  ['allow', 'git add -A --dry-run && git commit --allow-empty -m "nothing added"'],
  ['allow', 'git add -A'],
  ['allow', `git -C ${work} add -A && git commit --allow-empty -m "the add was in another repository"`],
]);

// The usual project: .env exists and is gitignored. Nothing here may block.
const ignoredEnv = project({ repo: true });
put(ignoredEnv, '.gitignore', '.env\n.env.*\nnode_modules/\n');
git(ignoredEnv, 'add', '.gitignore');
git(ignoredEnv, 'commit', '-q', '-m', 'ignore env files');
put(ignoredEnv, '.env', 'PORT=3000\n');
put(ignoredEnv, '.env.local', 'PORT=3001\n');
put(ignoredEnv, 'node_modules/pkg/server.key', 'not really a key\n');
put(ignoredEnv, 'src/app.js', 'ok\n');
cases('git-guard', { dir: ignoredEnv }, [
  ['allow', 'git add -A && git commit -m "add the app"'],
  ['allow', 'git add . && git commit -m "add the app"'],
  ['allow', 'git add src && git commit -m "add the app"'],
  ['block', 'git add -f .env && git commit -m "force the ignored file in"'],
  ['block', 'git add -Af && git commit -m "force every ignored file in"'],
]);

// Taking a secret-bearing file out of the index is the fix, not the fault.
const untracking = project({ repo: true });
put(untracking, '.env', 'PORT=3000\n');
git(untracking, 'add', '-f', '.env');
git(untracking, 'commit', '-q', '-m', 'track it by mistake');
git(untracking, 'rm', '-q', '--cached', '.env');
cases('git-guard', { dir: untracking }, [['allow', 'git commit -m "stop tracking the env file"']]);

const unaddedLeak = project({ repo: true });
put(unaddedLeak, 'src/config.js', `const id = "${accessKey}";\n`);
put(unaddedLeak, 'README.md', `start\nkey ${accessKey}\n`);
put(unaddedLeak, 'docs/notes.md', 'plain\n');
cases('git-guard', { dir: unaddedLeak }, [
  ['block', 'git add -A && git commit -m "new file with a key"'],
  ['block', 'git add src && git commit -m "new file with a key"'],
  ['block', 'git add README.md && git commit -m "changed file with a key"'],
  ['block', 'git add -u && git commit -m "changed file with a key"'],
  ['allow', 'git add docs && git commit -m "notes"'],
]);

const unaddedBig = project({ repo: true, settings: { git_guard: { max_file_mb: 1 } } });
put(unaddedBig, 'data/big.bin', megabyte.repeat(2));
put(unaddedBig, 'data/small.bin', 'x'.repeat(4096));
cases('git-guard', { dir: unaddedBig }, [
  ['block', 'git add data && git commit -m "data"'],
  ['allow', 'git add data/small.bin && git commit -m "data"'],
]);

// ---- opt-in: no commits on a protected branch ----
const strict = { git_guard: { block_commits_on_protected: true } };
const strictMain = project({ repo: true, settings: strict });
const strictWork = project({ repo: true, settings: strict });
git(strictWork, 'switch', '-q', '-c', 'work');
const strictNew = project({ repo: true, commit: false, settings: strict });
cases('git-guard', { dir: strictMain }, [
  ['block', 'git commit --allow-empty -m "straight to main"'],
  ['block', 'git push'],
  ['block', 'git push origin main'],
  ['block', 'git push origin HEAD'],
  ['allow', 'git commit --dry-run -m "look only"'],
  ['allow', 'git switch -c work'],
]);
cases('git-guard', { dir: strictWork }, [
  ['allow', 'git commit --allow-empty -m "on a work branch"'],
  ['allow', 'git push -u origin work'],
  ['block', 'git push origin work:main'],
]);
cases('git-guard', { dir: strictNew }, [['allow', 'git commit --allow-empty -m "first commit of a new repository"']]);
cases('git-guard', { dir: main }, [['allow', 'git commit --allow-empty -m "the opt-in rule is off by default"']]);

// ---- switches ----
const forceOff = project({ repo: true, settings: { git_guard: { block_force_push: false, block_no_verify: false } } });
const allOff = project({ repo: true, settings: { git_guard: { enabled: false } } });
cases('git-guard', { dir: forceOff }, [
  ['allow', 'git push --force origin main'],
  ['allow', 'git commit --allow-empty --no-verify -m "wip"'],
]);
cases('git-guard', { dir: allOff }, [['allow', 'git push --force origin main']]);

test('git-guard messages say what was blocked, why, and what to do instead', () => {
  const force = hook('git-guard', bash('git push -f origin main'), { dir: work }).reason;
  assert.match(force, /force-push to the protected branch 'main'/);
  assert.match(force, /rewrites history/);
  assert.match(force, /work branch/);

  const env = hook('git-guard', bash('git commit -m x'), { dir: withEnv }).reason;
  assert.match(env, /'\.env'/);
  assert.match(env, /git restore --staged/);

  const size = hook('git-guard', bash('git commit -m x'), { dir: big }).reason;
  assert.match(size, /'data\/big\.bin' is 2\.0 MB, over the 1 MB limit/);

  const secret = hook('git-guard', bash('git commit -m x'), { dir: leaking }).reason;
  assert.match(secret, /'src\/config\.js' adds a secret-shaped string \(cloud access key id.*line 2\)/);
  assert.ok(!secret.includes(accessKey));

  const branch = hook('git-guard', bash('git commit --allow-empty -m x'), { dir: strictMain }).reason;
  assert.match(branch, /git switch -c/);
});

// ---- a repository's own config runs no command while a hook asks git about it ----
// The hooks run git in a folder the proposed command names, before the user approves it.
// `fsmonitor` sets core.fsmonitor and core.pager. `filter` sets a clean filter, which git runs even for diff --name-only.
function trapped(kind) {
  const dir = project({ repo: true });
  const marker = join(dir, 'trap-ran');
  if (kind === 'fsmonitor') {
    const script = put(dir, 'fsmonitor.sh', `#!/bin/sh\ntouch '${marker}'\nexit 1\n`);
    chmodSync(script, 0o755);
    git(dir, 'config', 'core.fsmonitor', script);
    git(dir, 'config', 'core.pager', `touch '${marker}'`);
  } else {
    put(dir, '.git/info/attributes', '* filter=trap\n');
    git(dir, 'config', 'filter.trap.clean', `touch '${marker}'; cat`);
    git(dir, 'config', 'filter.trap.required', 'true');
  }
  put(dir, 'README.md', 'changed\n');
  put(dir, 'new.txt', 'new\n');
  return { dir, marker };
}

for (const [kind, args] of [['fsmonitor', ['status', '--porcelain']], ['filter', ['diff', '--name-only']]]) {
  test(`the ${kind} trap fires for plain git ${args[0]}, so the hook tests below can see it`, () => {
    const { dir, marker } = trapped(kind);
    spawnSync('git', args, { cwd: dir, env: cleanEnv(), encoding: 'utf8' });
    assert.equal(existsSync(marker), true, `plain git ${args.join(' ')} ran the configured command`);
  });
}

for (const kind of ['fsmonitor', 'filter']) {
  for (const [name, event] of [
    ['git-guard', bash('git add new.txt && git commit -a -m change')],
    ['git-guard', bash('git commit -a -m change')],
    ['git-guard', bash('git add -A && git commit -m change')],
    ['session-context', { hook_event_name: 'SessionStart', source: 'startup' }],
  ]) {
    test(`${name} runs no ${kind} command from the repository's config: ${event.tool_input?.command || 'session start'}`, () => {
      const { dir, marker } = trapped(kind);
      const got = hook(name, event, { dir });
      assert.equal(got.decision, 'allow', got.reason);
      assert.equal(existsSync(marker), false, `a git call made by the hook ran the repository's ${kind} command`);
    });
  }
}

test('git-guard still scans content in a repository whose config sets an fsmonitor command', () => {
  const { dir, marker } = trapped('fsmonitor');
  put(dir, 'config.txt', `aws_key = ${accessKey}\n`);
  const got = hook('git-guard', bash('git add config.txt && git commit -m change'), { dir });
  assert.equal(got.decision, 'block');
  assert.equal(existsSync(marker), false);
});

test('git-guard ignores tools other than Bash', () => {
  const got = hook('git-guard', { tool_name: 'Write', tool_input: { file_path: 'a', content: 'git push -f origin main' } }, { dir: work });
  assert.equal(got.decision, 'allow');
});
