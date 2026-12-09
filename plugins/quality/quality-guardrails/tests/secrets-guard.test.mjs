import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { bash, cases, edit, hook, multiEdit, notebookEdit, project, write } from './harness.mjs';

// Secret-shaped fixtures are built by joining strings, so no file in this repo holds one.
const body = 'a8Kd02LmQx7Zp4Rt9Vb3';
const accessKey = ['AKIA', 'Q7RT2MNB5VXL9DKW'].join('');
const documentedKey = ['AKIA', 'IOSFODNN7', 'EXAMPLE'].join('');
const hostToken = ['ghp', `${body}Nc6Hy1Wf5Sg0Ju2E`].join('_');
const liveKey = ['sk', 'live', body].join('_');
const serviceKey = ['sk', 'ant', 'api03', `${body}Nc6Hy1Wf5`].join('-');
const chatToken = ['xoxb', '2048576123', body].join('-');
const pemHead = ['-----BEGIN', 'RSA', 'PRIVATE', 'KEY-----'].join(' ');
const pemBlock = [pemHead, `MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7${body}`, 'more'].join('\n');
const remoteUrl = ['postgres://app', 'S3cr3tPassw0rd9@db.internal.corp/app'].join(':');
const localUrl = ['postgres://postgres', 'postgres@localhost:5432/app'].join(':');
const variableUrl = ['postgres://app', '${DB_PASSWORD}@db.internal.corp/app'].join(':');
const quotedSetting = ['api_key', `"${body}"`].join(' = ');
const jsonSetting = ['"client_secret"', `"${body}"`].join(': ');
const envLine = ['API_TOKEN', `${body}Nc6H`].join('=');
const publicSetting = ['apiKey', `"pk_test_51H8${body}"`].join(': ');

const dir = project();
const at = (name) => join(dir, name);

cases('secrets-guard', { dir }, [
  ['block', 'Write with a cloud access key id', write(at('src/config.js'), `const id = "${accessKey}";\n`)],
  ['block', 'Edit that adds a code-host token', edit(at('deploy.sh'), `TOKEN=${hostToken}`)],
  ['block', 'MultiEdit where the second edit adds a payment live key', multiEdit(at('pay.py'), 'x = 1', `key = "${liveKey}"`)],
  ['block', 'NotebookEdit that adds an AI service key', notebookEdit(at('nb.ipynb'), `client = Client("${serviceKey}")`)],
  ['block', 'Write with a chat-platform token', write(at('bot.py'), `bot = Bot("${chatToken}")\n`)],
  ['block', 'Write with a private key block', write(at('deploy/key.txt'), `${pemBlock}\n`)],
  ['block', 'Write with a database URL that carries a password', write(at('settings.py'), `DATABASE = "${remoteUrl}"\n`)],
  ['block', 'Write with a secret-named setting and a generated value', write(at('app.rb'), `${quotedSetting}\n`)],
  ['block', 'Write with a secret-named JSON key and a generated value', write(at('app.json'), `{${jsonSetting}}\n`)],
  ['block', 'Write of an env-style line with a generated value', write(at('.env'), `PORT=3000\n${envLine}\n`)],
  ['block', 'Write of a markdown file that holds a real-shaped key', write(at('README.md'), `Use ${accessKey} to log in.\n`)],

  ['allow', 'Write with a variable reference', write(at('src/config.js'), 'const key = process.env.API_KEY;\n')],
  ['allow', 'Write with a ${VAR} placeholder', write(at('app.rb'), 'api_key = "${API_KEY_FROM_VAULT}"\n')],
  ['allow', 'Write with a redacted placeholder', write(at('app.yml'), 'api_key: "<REDACTED-REDACTED-REDACTED>"\n')],
  ['allow', 'Write with the documented example key', write(at('docs/setup.md'), `Example: ${documentedKey}\n`)],
  ['allow', 'Write that only names a private key header', write(at('scan.js'), `if (text.includes("${pemHead}")) fail();\n`)],
  ['allow', 'Write with a database URL and no password', write(at('settings.py'), 'DATABASE = "postgres://db.internal.corp/app"\n')],
  ['allow', 'Write with a local database URL and a development password', write(at('compose.yml'), `url: ${localUrl}\n`)],
  ['allow', 'Write with a database URL whose password is a variable', write(at('settings.py'), `DATABASE = "${variableUrl}"\n`)],
  ['allow', 'Write with a hand-written password', write(at('spec.rb'), 'password = "correct-horse-battery-staple"\n')],
  ['allow', 'Write with a secret-named setting that holds a URL', write(at('auth.py'), 'token = "https://auth.internal.corp/oauth2/v1/token"\n')],
  ['allow', 'Write where a longer name only starts with a secret word', write(at('auth.py'), `token_table = "${body}"\n`)],
  ['allow', 'Write with a key that is public by design', write(at('web/pay.js'), `${publicSetting}\n`)],
  ['allow', 'Edit that removes a secret', edit(at('deploy.sh'), 'TOKEN="$DEPLOY_TOKEN"', `TOKEN=${hostToken}`)],
  ['allow', 'Write of ordinary code', write(at('src/sum.js'), 'export const sum = (a, b) => a + b;\n')],

  ['block', `echo "KEY=${liveKey}" >> .env`],
  ['block', `curl -H "Authorization: Bearer ${hostToken}" https://api.internal.corp/v1/user`],
  ['block', `git commit -m "add key ${accessKey}"`],
  ['block', `cat > config.ini <<EOF\n${quotedSetting}\nEOF`],
  ['allow', 'curl -H "Authorization: Bearer $DEPLOY_TOKEN" https://api.internal.corp/v1/user'],
  ['allow', `grep -rn "${documentedKey}" docs/`],
  ['allow', 'git status --short'],
  ['allow', 'a Read call is not a write', { tool_name: 'Read', tool_input: { file_path: at('x'), content: accessKey } }],
]);

const fixtures = project({ settings: { secrets_guard: { allow_paths: ['tests/fixtures/*', '*.snap'] } } });
cases('secrets-guard', { dir: fixtures }, [
  ['allow', 'Write to a path under allow_paths', write(join(fixtures, 'tests/fixtures/keys.txt'), accessKey)],
  ['allow', 'Write to a file name under allow_paths', write(join(fixtures, 'src/ui/list.snap'), accessKey)],
  ['block', 'Write of the same text outside allow_paths', write(join(fixtures, 'src/keys.txt'), accessKey)],
]);

const off = project({ settings: { secrets_guard: { enabled: false } } });
cases('secrets-guard', { dir: off }, [
  ['allow', 'Write with a key when the guard is off', write(join(off, 'a.js'), accessKey)],
  ['allow', `echo ${accessKey} > a.txt`],
]);

const loose = project({ settings: { secrets_guard: { scan_commands: false, generic_assignments: false } } });
cases('secrets-guard', { dir: loose }, [
  ['allow', `echo ${accessKey} > a.txt`],
  ['allow', 'Write with a secret-named setting when generic_assignments is off', write(join(loose, 'app.rb'), quotedSetting)],
  ['block', 'Write with a key shape when only generic_assignments is off', write(join(loose, 'a.js'), accessKey)],
]);

const custom = project({ settings: { secrets_guard: { extra_patterns: ['INTERNAL-[0-9]{8}', '('] } } });
cases('secrets-guard', { dir: custom }, [
  ['block', 'Write that matches a project pattern', write(join(custom, 'a.txt'), 'id INTERNAL-20481357')],
  ['allow', 'Write that does not match a project pattern', write(join(custom, 'a.txt'), 'id INTERNAL-204')],
]);

test('secrets-guard says which shape and line, and never repeats the secret', () => {
  const got = hook('secrets-guard', write(at('src/config.js'), `line one\nconst id = "${accessKey}";\n`), { dir });
  assert.match(got.reason, /cloud access key id/);
  assert.match(got.reason, /line 2/);
  assert.match(got.reason, /placeholder or a variable reference/);
  assert.ok(!got.reason.includes(accessKey));
});

test('secrets-guard reports a broken project pattern and keeps working', () => {
  const got = hook('secrets-guard', write(join(custom, 'a.txt'), 'plain'), { dir: custom });
  assert.equal(got.decision, 'allow');
  assert.match(got.stderr, /extra_patterns item 2 is not a valid pattern/);
});

test('secrets-guard blocks a command with the same reply shape as a write', () => {
  const got = hook('secrets-guard', bash(`export STRIPE=${liveKey}`), { dir });
  assert.equal(got.decision, 'block');
  assert.match(got.reason, /environment variable/);
});
