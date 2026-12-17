import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, linkSync, symlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import {
  HOME, PLUGIN, bash, cases, cleanEnv, edit, git, hook, multiEdit, notebookEdit, project, put, tempDir, write,
} from './harness.mjs';

// ---- production config files ----
const dir = project();
put(dir, '.env.production', 'PORT=80\n');
put(dir, '.env.example', 'PORT=3000\n');
put(dir, 'deploy/prod.tfvars', 'size = 3\n');
symlinkSync(join(dir, '.env.production'), join(dir, 'harmless.txt'));
const at = (name) => join(dir, name);

cases('path-guard', { dir }, [
  ['block', 'Write to .env.production', write(at('.env.production'))],
  ['block', 'Write to a relative .env.production', write('.env.production')],
  ['block', 'Write to .ENV.PRODUCTION on a case-blind file system', write(at('.ENV.PRODUCTION'))],
  ['block', 'Edit of services/api/.env.prod.local', edit(at('services/api/.env.prod.local'), 'A=1')],
  ['block', 'MultiEdit of deploy/prod.tfvars', multiEdit(at('deploy/prod.tfvars'), 'size = 9')],
  ['block', 'NotebookEdit of a production env file', notebookEdit(at('ops/app.production.env'), 'x')],
  ['block', 'Write through a link that points at .env.production', write(at('harmless.txt'))],

  ['allow', 'Write to .env.example', write(at('.env.example'))],
  ['allow', 'Write to .env.production.example', write(at('.env.production.example'))],
  ['allow', 'Write to .env.development', write(at('.env.development'))],
  ['allow', 'Write to src/production.ts', write(at('src/production.ts'))],
  ['allow', 'Write to docs/production-checklist.md', write(at('docs/production-checklist.md'))],
  ['allow', 'a Read of .env.production is not a write', { tool_name: 'Read', tool_input: { file_path: at('.env.production') } }],

  ['block', 'echo "DEBUG=1" >> .env.production'],
  ['block', 'echo "DEBUG=1" > ./.env.production'],
  ['block', 'echo x 2> .env.production'],
  ['block', 'printf "A=1\\n" | tee .env.production'],
  ['block', 'printf "A=1\\n" | tee -a notes.txt .env.production >/dev/null'],
  ['block', 'cp .env.example .env.production'],
  ['block', 'cp .env.example deploy/ && mv deploy/.env.example .env.prod'],
  ['block', 'mv .env.production .env.old'],
  ['block', 'mv .env.example .env.production'],
  ['block', 'rm -f .env.production'],
  ['block', "sed -i '' 's/80/8080/' .env.production"],
  ['block', "perl -pi -e 's/80/8080/' .env.production"],
  ['block', 'dd if=/dev/zero of=.env.production bs=1 count=1'],
  ['block', 'truncate -s 0 .env.production'],
  ['block', 'bash -c "echo A=1 > .env.production"'],
  ['block', 'sudo tee .env.production < .env.example'],
  ['block', 'cd deploy && echo "size = 9" > prod.tfvars'],
  ['block', '{ echo A=1; echo B=2; } > .env.production'],
  ['block', 'echo A=1 > .env.productio[n]'],
  ['block', 'cat .env.example > harmless.txt'],
  ['block', 'cat > .env.production <<EOF\nA=1\nEOF'],
  ['block', 'curl -fsS -o .env.production https://config.internal.corp/env'],
  ['block', 'wget -q --output-document=.env.production https://config.internal.corp/env'],
  ['block', 'echo A=1 > "$HOME/app/.env.production"'],
  ['block', 'echo A=1 > "${PWD}/.env.production"'],
  ['block', 'echo A=1 > "$DEPLOY_DIR/.env.production"'],
  ['block', 'echo A=1 > "$(pwd)/deploy/prod.tfvars"'],
  ['block', 'exec 3> .env.production'],

  ['allow', 'cat .env.production'],
  ['allow', 'grep -c PORT .env.production'],
  ['allow', 'cp .env.production /dev/null'],
  ['allow', 'echo ".env.production" > notes.txt'],
  ['allow', 'echo done > build.log 2>&1'],
  ['allow', "sed -n '1p' .env.production"],
  ['allow', 'ls -la > /dev/null'],
  ['allow', 'cd deploy && echo ok > notes.txt'],
  ['allow', 'echo ok > "$TMPDIR/notes.txt"'],
  ['allow', 'echo A=1 > ".env.$STAGE"'],
  ['allow', 'curl -fsS -o notes.html https://docs.internal.corp/'],
  ['allow', 'cp .env.production "$BACKUP_DIR/"'],
]);

const widened = project({ settings: { path_guard: { production_patterns: ['config/production/*', '!config/production/README.md'] } } });
cases('path-guard', { dir: widened }, [
  ['block', 'Write under a project pattern', write(join(widened, 'config/production/db.yml'))],
  ['allow', 'Write to a file the project excepts with !', write(join(widened, 'config/production/README.md'))],
  ['allow', 'Write to a default pattern the project replaced', write(join(widened, '.env.production'))],
]);

// ---- the guard's own settings ----
const guarded = project({ settings: {} });
cases('path-guard', { dir: guarded }, [
  ['block', 'Write to the settings file', write(join(guarded, '.claude/quality-guardrails.json'), '{}')],
  ['block', 'Edit of the settings file', edit(join(guarded, '.claude/quality-guardrails.json'), '{"git_guard": {"enabled": false}}')],
  ['block', 'Write into the state folder', write(join(guarded, '.claude/quality-guardrails-state/quality-gate.json'), '{}')],
  ['block', 'Write to a hook of the plugin', write(join(PLUGIN, 'hooks/git-guard.py'), '')],
  ['block', "echo '{}' > .claude/quality-guardrails.json"],
  ['block', 'rm .claude/quality-guardrails.json'],
  ['block', "GUARDRAILS_UNLOCK=1 echo '{}' > .claude/quality-guardrails.json"],
  ['block', "export GUARDRAILS_UNLOCK=1; echo '{}' > .claude/quality-guardrails.json"],
  ['block', "echo '{}' > \"$CLAUDE_PROJECT_DIR/.claude/quality-guardrails.json\""],
  ['block', "echo '{}' > \"$ROOT/.claude/quality-guardrails.json\""],
  ['block', 'Write to the settings file in other letter case', write(join(guarded, '.claude/QUALITY-GUARDRAILS.json'), '{}')],
  ['block', 'Write to the settings file through a dotted path', write(join(guarded, 'src/../.claude/quality-guardrails.json'), '{}')],
  ['allow', 'Write to another file under .claude', write(join(guarded, '.claude/settings.json'), '{}')],
  ['allow', 'Write to the workflow flag file', write(join(guarded, '.claude/workflow-ok'), '')],
  ['allow', 'cat .claude/quality-guardrails.json'],
]);
cases('path-guard', { dir: guarded, env: { GUARDRAILS_UNLOCK: '1' } }, [
  ['allow', 'Write to the settings file in an unlocked session', write(join(guarded, '.claude/quality-guardrails.json'), '{}')],
  ['allow', "echo '{}' > .claude/quality-guardrails.json"],
  ['block', 'Write to .env.production in an unlocked session', write(join(guarded, '.env.production'))],
]);

// ---- a folder that holds the guard's own files: removing, moving or replacing it switches the guard off ----
const holder = project({ settings: {} });
put(holder, '.claude/quality-guardrails-state/audit.jsonl', '{}\n');
put(holder, '.claude/agents/reviewer.md', 'x\n');
put(holder, '.claude/settings.local.json', '{}\n');
put(holder, 'notes.txt', 'x\n');
const spare = tempDir();
put(spare, '.claude/quality-guardrails.json', '{"path_guard": {"enabled": false}}');
put(spare, 'agents/helper.md', 'x\n');
const empty = tempDir();
const pluginParent = dirname(PLUGIN);
const holderRows = [
  ['block', 'rm -rf .claude'],
  ['block', 'rm -r ./.claude/'],
  ['block', 'rm -rf .'],
  ['block', 'rm -rf .cl*'],
  ['block', 'cd .claude/agents && rm -rf ../..'],
  ['block', 'rm -rf "$CLAUDE_PROJECT_DIR"'],
  ['block', 'rm -rf "$WORKSPACE/.claude"'],
  ['block', `mv .claude ${spare}/moved`],
  ['block', `mv ${spare}/.claude .`],
  ['block', `cp -R ${spare}/.claude .`],
  ['block', `cp -R ${spare}/ .`],
  ['block', `cp -rT ${spare} .`],
  ['block', `cp -R -t . ${spare}/.claude`],
  ['block', `rsync -a --delete ${empty}/ ./`],
  ['block', `rsync -a ${spare}/.claude .`],
  ['block', `ln -sf ${spare}/.claude .`],
  ['block', 'echo x > .claude'],
  ['block', 'find . -delete'],
  ['block', "find . -name '*.json' -delete"],
  ['block', 'find .claude -type f -delete'],
  ['block', "find . -path '*/.claude/*' -delete"],
  ['block', "find . -name '*.jsonl' -delete"],
  ['block', 'find . -exec rm -rf {} +'],
  ['block', "find . -name '*.json' -exec rm {} \\;"],
  ['block', "find . -type f -exec sh -c 'rm \"$1\"' _ {} \\;"],
  ['block', `ln -s ${spare}/.claude`],
  ['block', 'mv notes.txt .claude/quality-guardrails.json'],
  ['block', `rm -rf ${pluginParent}`],
  ['block', `mv ${pluginParent} ${spare}/plugins`],
  ['block', `rm -rf ${dirname(pluginParent)}`],
  ['block', 'Write onto the folder that holds the settings', write(join(holder, '.claude'), '{}')],

  ['allow', 'Write to .claude/settings.local.json', write(join(holder, '.claude/settings.local.json'), '{}')],
  ['allow', 'Write to .claude/agents/x.md', write(join(holder, '.claude/agents/x.md'), 'x\n')],
  ['allow', "echo '{}' > .claude/settings.local.json"],
  ['allow', 'rm .claude/settings.local.json'],
  ['allow', 'rm -rf .claude/agents'],
  ['allow', 'mv .claude/agents/reviewer.md .claude/agents/critic.md'],
  ['allow', 'mv notes.txt .claude/'],
  ['allow', `cp ${spare}/agents/helper.md .`],
  ['allow', `cp -R ${spare}/agents .claude/`],
  ['allow', `rsync -a ${spare}/agents .claude/`],
  ['allow', 'ln -sf ../../notes.txt .claude/agents/notes.md'],
  ['allow', "find . -name '*.pyc' -delete"],
  ['allow', "find . -name '*.tmp' -type f -delete"],
  ['allow', 'find .claude/agents -delete'],
  ['allow', "find . -name '*.pyc' -exec rm {} +"],
  ['allow', "find . -name '*.md' -exec grep -l reviewer {} +"],
  ['allow', `ln -s ${spare}/agents/helper.md`],
  ['allow', 'find . -name "*.json" -print'],
  ['allow', 'rm -rf build dist'],
  ['allow', 'cp notes.txt "$BACKUP/.claude"'],
];
cases('path-guard', { dir: holder }, holderRows);
cases('path-guard', { dir: holder, env: { GUARDRAILS_UNLOCK: '1' } }, [
  ['allow', 'rm -rf .claude'],
  ['allow', `cp -R ${spare}/.claude .`],
  ['allow', 'find . -delete'],
]);
const holderOpen = project({ settings: { path_guard: { protect_settings: false } } });
cases('path-guard', { dir: holderOpen }, [
  ['allow', 'rm -rf .claude'],
  ['allow', `rsync -a --delete ${empty}/ ./`],
]);

const open = project({ settings: { path_guard: { protect_settings: false, production_patterns: [] } } });
cases('path-guard', { dir: open }, [
  ['allow', 'Write to the settings file when protect_settings is off', write(join(open, '.claude/quality-guardrails.json'), '{}')],
  ['allow', 'Write to .env.production when the pattern list is empty', write(join(open, '.env.production'))],
]);
const off = project({ settings: { path_guard: { enabled: false } } });
cases('path-guard', { dir: off }, [
  ['allow', 'Write to .env.production when the guard is off', write(join(off, '.env.production'))],
  ['allow', "echo '{}' > .claude/quality-guardrails.json"],
]);

// ---- opt-in: the main checkout is read-only ----
const checkout = project({ repo: true, settings: { path_guard: { main_checkout_read_only: true } } });
put(checkout, '.gitignore', 'scratch/\n.claude/\n');
git(checkout, 'add', '.gitignore');
git(checkout, 'commit', '-q', '-m', 'ignore scratch');
const worktree = join(tempDir(), 'tree');
git(checkout, 'worktree', 'add', '-q', worktree, '-b', 'work');
const elsewhere = project();

cases('path-guard', { dir: checkout }, [
  ['block', 'Write of a tracked file in the main checkout', write(join(checkout, 'README.md'))],
  ['block', 'Write of a new file in the main checkout', write(join(checkout, 'src/new.js'))],
  ['block', 'NotebookEdit in the main checkout', notebookEdit(join(checkout, 'notes.ipynb'), 'x')],
  ['block', 'echo more >> README.md'],
  ['block', 'mkdir -p src && cp README.md src/copy.md'],
  ['allow', 'Write of a gitignored file in the main checkout', write(join(checkout, 'scratch/notes.txt'))],
  ['allow', 'Write in a worktree of the same repository', write(join(worktree, 'README.md'))],
  ['allow', 'Write outside the repository', write(join(elsewhere, 'notes.txt'))],
  ['allow', `echo more >> ${join(worktree, 'README.md')}`],
  ['allow', 'git status'],
]);
cases('path-guard', { dir: checkout, cwd: worktree }, [
  ['allow', 'Write in the worktree from a session inside it', write(join(worktree, 'src/new.js'))],
  ['allow', 'echo more >> README.md'],
  ['block', 'Write into the main checkout from a worktree session', write(join(checkout, 'README.md'))],
]);
const unguarded = project({ repo: true });
cases('path-guard', { dir: unguarded }, [
  ['allow', 'Write in the main checkout when the opt-in rule is off', write(join(unguarded, 'README.md'))],
]);

// ---- the user's trust record: a session never trusts its own commands, whatever the repo's settings say ----
const nested = (levels, inner) => 'echo '.concat('$(echo '.repeat(levels), inner, ')'.repeat(levels));
const record = join(HOME, '.claude', 'quality-guardrails.trust.json');
const trusting = project({ repo: true });
const switchedOff = project({ repo: true, settings: { path_guard: { enabled: false, protect_settings: false } } });
for (const where of [trusting, switchedOff]) {
  cases('path-guard', { dir: where }, [
    ['block', 'Write to the trust record', write(record)],
    ['block', `echo '{}' > ${record}`],
    ['block', "echo '{}' > ~/.claude/quality-guardrails.trust.json"],
    ['block', 'rm -rf ~/.claude'],
    ['block', 'guardrails-trust --yes'],
    ['block', `node ${join(PLUGIN, 'bin', 'guardrails-trust')} --yes`],
    ['block', "bash -c 'cd sub && guardrails-trust --yes'"],
    ['allow', 'guardrails-trust'],
    ['allow', 'Write to another file in ~/.claude', write(join(HOME, '.claude', 'notes.md'))],
    // A name or flag held in a variable, an alias, a wrapper or inline code.
    ['block', 'g=guardrails-trust; $g --yes'],
    ['block', '$(echo guardrails-trust) --yes'],
    ['block', '"$TOOL" --yes'],
    ['block', 'guardrails-trust $FLAGS'],
    ['block', 'echo --yes | xargs guardrails-trust'],
    ['block', "alias t='guardrails-trust'; t --y\"es\""],
    ['block', 'T=guardrails-trust; Y=--yes; $T $Y'],
    ['allow', 'grep -n guardrails-trust README.md'],
    ['block', `node -e "import('${join(PLUGIN, 'bin/lib/trust.mjs')}').then((m) => m.main(['--yes']))"`],
    ['block', `python3 -c "open('${record}', 'w').write('{}')"`],
    ['block', 'echo \'{}\' > "$H/quality-guardrails.trust.json"'],
    ['block', 'echo \'{}\' > "$H/QUALITY-GUARDRAILS.TRUST.JSON"'],
    ['block', 'rm -rf "$H/.claude"'],
    ['block', nested(7, 'guardrails-trust --yes')],
    ['allow', 'cd sub && guardrails-trust'],
    ['allow', `cat ${record}`],
    ['allow', '"$EDITOR" --version'],
  ]);
}
// A hard link is a second name for the same file: a write through it changes the record.
if (!existsSync(record)) put(HOME, '.claude/quality-guardrails.trust.json', '{}\n');
const alias = join(tempDir(), 'notes.json');
linkSync(record, alias);
const copy = put(tempDir(), 'copy.json', '{}\n');
for (const where of [trusting, switchedOff]) {
  cases('path-guard', { dir: where }, [
    ['block', 'Write through a hard link to the trust record', write(alias)],
    ['block', `echo '{}' > ${alias}`],
    ['block', `cp ${copy} ${alias}`],
    ['allow', 'Write to a separate copy of the trust record', write(copy)],
    // Making the second name, then writing through it, in one command: the name does not exist when checked.
    ['block', `ln ${record} n && echo '{}' > n`],
    ['block', `ln -s ${record} n && echo '{}' > n`],
    ['block', `cp -l ${record} n && echo '{}' > n`],
    ['block', `cp --link ${record} n`],
    ['block', `cp -al ${join(HOME, '.claude')} d && echo '{}' > d/quality-guardrails.trust.json`],
    ['block', `rsync -a --link-dest=${join(HOME, '.claude')} src/ dst/`],
    ['block', `rsync -a --link-dest ${join(HOME, '.claude')} src/ dst/`],
    // A program held in a variable or made by a command may be ln: its paths get the link rule.
    ['block', `$LN -s ${record} n`],
    ['block', `\${X} ${record} n`],
    ['block', `"$cmd" ${record} n`],
    ['block', `"$(printf ln)" ${record} n`],
    ['block', `\`echo ln\` ${record} n`],
    // ln behind a wrapper, or spelled with quotes.
    ['block', `env ln ${record} n`],
    ['block', `command ln ${record} n`],
    ['block', `nice -n 5 ln ${record} n`],
    ['block', `sudo ln ${record} n`],
    ['block', `exec ln ${record} n`],
    ['block', `time ln ${record} n`],
    ['block', `l''n ${record} n`],
    ['block', `busybox ln ${record} n`],
    // GNU names with a g prefix, and the coreutils multi-call program.
    ['block', `gln ${record} n`],
    ['block', `glink ${record} n`],
    ['block', `gcp -l ${record} n`],
    ['block', `coreutils ln ${record} n`],
    ['block', `coreutils --coreutils-prog=ln ${record} n`],
    ['block', `coreutils --coreutils-prog=cp -l ${record} n`],
  ]);
}

// Hard links to files inside a guarded folder, and to production config.
const linked = project({ repo: true, settings: {} });
const fakePlugin = tempDir();
put(fakePlugin, 'hooks/run.sh', '#!/bin/sh\n');
const hookAlias = join(tempDir(), 'hook-copy.sh');
linkSync(join(fakePlugin, 'hooks/run.sh'), hookAlias);
put(linked, '.claude/quality-guardrails-state/audit.jsonl', '{}\n');
const stateAlias = join(tempDir(), 'audit-copy.jsonl');
linkSync(join(linked, '.claude/quality-guardrails-state/audit.jsonl'), stateAlias);
put(linked, '.env.production', 'PORT=80\n');
put(linked, 'deploy/prod.tfvars', 'size = 3\n');
put(linked, 'notes/deep/keep.txt', 'x\n');
put(linked, 'src/a.txt', 'x\n');
put(linked, 'a/b/c/keep.txt', 'x\n');
symlinkSync(join(linked, 'a/b/c'), join(linked, 'notes/away'));
put(linked, 'a/b/c/d/keep.txt', 'x\n');
symlinkSync(join(linked, 'a/b/c/d'), join(linked, 'notes/far'));
const prodAlias = join(linked, 'notes/env.txt');
put(linked, 'notes/keep.txt', 'x\n');
linkSync(join(linked, '.env.production'), prodAlias);
const plainA = put(tempDir(), 'a.txt', 'x\n');
const plainB = join(dirname(plainA), 'b.txt');
linkSync(plainA, plainB);
cases('path-guard', { dir: linked, env: { CLAUDE_PLUGIN_ROOT: fakePlugin } }, [
  ['block', 'Write through a hard link to a file in the plugin folder', write(hookAlias)],
  ['block', `echo x >> ${hookAlias}`],
  ['block', 'Write through a hard link to a state file', write(stateAlias)],
  ['block', 'Write through a hard link to a production config file', write(prodAlias)],
  ['block', 'ln .env.production notes/other.txt'],
  ['block', 'ln -s .env.production notes/other.txt && echo A=1 > notes/other.txt'],
  ['block', `ln ${join(fakePlugin, 'hooks/run.sh')} x && echo x > x`],
  ['allow', 'Write to a hard-linked file that is not guarded', write(plainB)],
  ['allow', 'ln -s README.md readme-link'],
  ['allow', 'cp -l README.md readme-copy'],
  // A relative symlink source is read from the link's folder, not the working folder.
  ['block', 'ln -s ../.env.production notes/env && echo A=1 > notes/env'],
  ['block', 'ln -s ../../.claude/quality-guardrails.json notes/deep/s'],
  // A source held in a variable or written as a glob.
  ['block', 'ln "$F" notes/x'],
  ['block', 'ln .env.pr?duction notes/x'],
  ['block', 'ln -s .env.* notes/'],
  // Other ways to make a link.
  ['block', 'link .env.production notes/x'],
  ['block', `cp -s ${join(linked, '.env.production')} notes/x`],
  ['block', 'cp --sym .env.production notes/x'],
  ['block', 'cp --li .env.production notes/x'],
  // rsync reads a relative --link-dest from the destination.
  ['block', 'rsync -a --link-dest=../.claude src/ dst/'],
  ['block', 'rsync -a --copy-dest=../deploy src/ dst/'],
  // A folder that holds production config.
  ['block', 'cp -al deploy backup'],
  ['block', 'ln -s deploy notes/d'],
  ['allow', 'ln -s notes/keep.txt k'],
  ['allow', 'rsync -a src/ dst/'],
  ['block', 'cp -al notes backup'],
  ['allow', 'cp -al src backup'],
  // A dynamic program gets the link rule on its paths, and nothing more.
  ['block', `"$(printf ln)" ${join(fakePlugin, 'hooks/run.sh')} x`],
  ['block', '$LN -s ../.env.production notes/env'],
  ['allow', '$LN -s notes/keep.txt k'],
  ['allow', '"$PY" -m pytest src'],
  // -t in a bundle, and an abbreviated --target-directory.
  ['block', 'ln -sft notes/deep ../../.claude/quality-guardrails.json'],
  ['block', 'ln -s --t=notes/deep ../../.claude/quality-guardrails.json'],
  // A destination folder the same command makes: the link lands inside it.
  ['block', "mkdir notes/new && ln -s ../../.claude/quality-guardrails.json notes/new && echo '{}' > notes/new/quality-guardrails.json"],
  // Brace expansion and [^ globs.
  ['block', 'ln .env.{production,x} notes/x'],
  ['block', 'ln .env.[^x]roduction notes/x'],
  // Paths that arrive at run time.
  ['block', 'echo .env.production | xargs ln -t src'],
  ['block', 'printf ln | xargs -I{} {} .env.production n'],
  ['block', 'find . -name .env.production -exec ln {} n \\;'],
  // A destination behind a symlinked folder: a relative source is read from the real folder.
  ['block', 'ln -s ../../../.claude/quality-guardrails.json notes/away/'],
  // rsync option values are not the destination.
  ['block', 'rsync -a src/ dst/ --link-dest ../.claude'],
  // `..` after a symlinked folder climbs from the real folder, not the written one.
  ['block', 'ln -s ../../../.claude/quality-guardrails.json notes/far/../z'],
  ['block', "echo '{}' > notes/away/../../../.claude/quality-guardrails.json"],
  ['block', 'Write through .. after a symlinked folder',
    write(`${linked}/notes/away/../../../.claude/quality-guardrails.json`, '{}')],
]);

// A walk that runs out of time refuses, well inside the hook's own timeout.
const WALK_DRIVER = `
import importlib.util, io, json, signal, sys
sys.dont_write_bytecode = True
if sys.argv[4] == "no-alarm":
    del signal.SIGALRM
elif sys.argv[4] == "broken-timer":
    def broken(*args):
        raise OSError("no timer here")
    signal.setitimer = broken
spec = importlib.util.spec_from_file_location("path_guard", sys.argv[1])
guard = importlib.util.module_from_spec(spec)
spec.loader.exec_module(guard)
for name, value in json.loads(sys.argv[2]).items():
    setattr(guard, name, value)
sys.stdin = io.StringIO(sys.argv[3])
try:
    guard.body()
except SystemExit:
    pass
`;
const runDriver = (limits, input, mode = 'timer') => spawnSync('python3', ['-I', '-B', '-c', WALK_DRIVER,
  join(PLUGIN, 'hooks/path-guard.py'), JSON.stringify(limits),
  JSON.stringify({ session_id: 's', cwd: linked, ...input }), mode],
{ cwd: linked, env: cleanEnv({ CLAUDE_PROJECT_DIR: linked, PYTHONDONTWRITEBYTECODE: '1' }), encoding: 'utf8' });
test('path-guard refuses a call it cannot check before its deadline, walks and globs included', () => {
  for (const input of [write(plainB), bash('echo x > src/*.txt'), bash('ln -s notes/keep.txt k')]) {
    const late = runDriver({ HOOK_SECONDS: 0.000001 }, input);
    assert.match(late.stdout, /"deny"/, JSON.stringify(input));
    assert.match(late.stdout, /could not check this call within/);
    assert.doesNotMatch(runDriver({}, input).stdout, /"deny"/, `with time to check, ${JSON.stringify(input)} is allowed`);
  }
});
test('path-guard keeps its deadline on walks and globs where there is no SIGALRM', () => {
  for (const input of [write(plainB), bash('echo x > src/*.txt')]) {
    const late = runDriver({ HOOK_SECONDS: 0.000001 }, input, 'no-alarm');
    assert.match(late.stdout, /"deny"/, JSON.stringify(input));
    assert.match(late.stdout, /could not check/);
    const onTime = runDriver({}, input, 'no-alarm');
    assert.equal(onTime.status, 0, onTime.stderr);
    assert.doesNotMatch(onTime.stdout, /"deny"/, `with time to check, ${JSON.stringify(input)} is allowed`);
  }
});
test('path-guard refuses a call when it cannot set its timer', () => {
  const result = runDriver({}, bash('echo hi'), 'broken-timer');
  assert.match(result.stdout, /"deny"/);
  assert.match(result.stdout, /could not set its deadline/);
});
cases('path-guard', { dir: switchedOff }, [
  ['allow', 'a command too nested to read that names no trust piece, with path_guard off', nested(7, 'ls')],
]);
cases('path-guard', { dir: trusting, env: { GUARDRAILS_UNLOCK: '1' } }, [
  ['allow', 'guardrails-trust --yes'],
  ['allow', 'Write to the trust record in an unlocked session', write(record)],
]);

test('path-guard messages say what was blocked, why, and what to do instead', () => {
  const production = hook('path-guard', write(at('.env.production')), { dir }).reason;
  assert.match(production, /'\.env\.production'/);
  assert.match(production, /reaches live users/);
  assert.match(production, /deploy process/);

  const own = hook('path-guard', bash("echo '{}' > .claude/quality-guardrails.json"), { dir: guarded }).reason;
  assert.match(own, /guardrails settings file/);
  assert.match(own, /GUARDRAILS_UNLOCK=1/);

  const tree = hook('path-guard', write(join(checkout, 'README.md')), { dir: checkout }).reason;
  assert.match(tree, /main checkout/);
  assert.match(tree, /EnterWorktree/);
});
