import assert from 'node:assert/strict';
import { chmodSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { bash, edit, hook, project, put, write } from './harness.mjs';

// A stand-in formatter: it upper-cases the file it is given, so a test can see that it ran on that file.
const FORMATTER = '#!/bin/sh\nfor f; do :; done\ntr a-z A-Z < "$f" > "$f.tmp" && mv "$f.tmp" "$f"\n';
const FAILING = '#!/bin/sh\necho "syntax error on line 3" >&2\nexit 1\n';

function withTool(dir, rel, body) {
  const path = put(dir, rel, body);
  chmodSync(path, 0o755);
  return path;
}

const run = (event, dir) => hook('format-on-edit', { hook_event_name: 'PostToolUse', ...event }, { dir });

test('format-on-edit is off by default and touches nothing', () => {
  const dir = project();
  withTool(dir, 'node_modules/.bin/prettier', FORMATTER);
  const file = put(dir, 'src/app.ts', 'const a = 1\n');
  const got = run(write(file), dir);
  assert.equal(got.status, 0);
  assert.equal(readFileSync(file, 'utf8'), 'const a = 1\n');
});

test('format-on-edit runs the project formatter it finds on the written file', () => {
  const dir = project({ settings: { format_on_edit: { enabled: true } } });
  withTool(dir, 'node_modules/.bin/prettier', FORMATTER);
  const file = put(dir, 'src/app.ts', 'const a = 1\n');
  const got = run(edit(file, 'x'), dir);
  assert.equal(got.status, 0, got.stderr);
  assert.equal(readFileSync(file, 'utf8'), 'CONST A = 1\n');
});

test('Biome only gets the file types it formats; Markdown goes to Prettier or nowhere', () => {
  const dir = project({ settings: { format_on_edit: { enabled: true } } });
  withTool(dir, 'node_modules/.bin/biome', FORMATTER);
  const ts = put(dir, 'src/app.ts', 'const a = 1\n');
  const md = put(dir, 'docs/notes.md', 'plain words\n');
  assert.equal(run(write(ts), dir).status, 0);
  assert.equal(run(write(md), dir).status, 0);
  assert.equal(readFileSync(ts, 'utf8'), 'CONST A = 1\n');
  assert.equal(readFileSync(md, 'utf8'), 'plain words\n', 'no Prettier here, so Markdown is left alone');
  withTool(dir, 'node_modules/.bin/prettier', FORMATTER);
  assert.equal(run(write(md), dir).status, 0);
  assert.equal(readFileSync(md, 'utf8'), 'PLAIN WORDS\n');
});

test('a configured command wins, takes the file as one argument, and never runs through a shell', () => {
  const dir = project({ settings: { format_on_edit: { enabled: true, commands: ['*.txt=./fmt {file}'] } } });
  withTool(dir, 'fmt', FORMATTER);
  const file = put(dir, 'notes; touch pwned.txt', 'hello\n');
  const renamed = put(dir, 'docs/a b; touch pwned.txt', 'hello\n');
  for (const target of [file, renamed]) run(write(target), dir);
  const txt = put(dir, 'docs/readme.txt', 'hello\n');
  const got = run(write(txt), dir);
  assert.equal(got.status, 0, got.stderr);
  assert.equal(readFileSync(txt, 'utf8'), 'HELLO\n');
  assert.throws(() => readFileSync(join(dir, 'pwned.txt')), 'no shell ran a file name');
});

test('format-on-edit fails open and loud', () => {
  const dir = project({ settings: { format_on_edit: { enabled: true, commands: ['*.py=./broken', '*.md=./missing-tool'] } } });
  withTool(dir, 'broken', FAILING);
  const py = put(dir, 'app.py', 'x=1\n');
  const broken = run(write(py), dir);
  assert.equal(broken.status, 0);
  assert.match(broken.stderr, /format-on-edit: formatter .*broken exited 1 on app\.py: syntax error on line 3/);
  assert.equal(readFileSync(py, 'utf8'), 'x=1\n');
  const missing = run(write(put(dir, 'README.md', 'a\n')), dir);
  assert.equal(missing.status, 0);
  assert.match(missing.stderr, /missing-tool is not installed/);
});

test('format-on-edit leaves files outside the project, other tools and unknown types alone', () => {
  const dir = project({ settings: { format_on_edit: { enabled: true } } });
  withTool(dir, 'node_modules/.bin/prettier', FORMATTER);
  const outside = put(project(), 'other.ts', 'keep\n');
  assert.equal(run(write(outside), dir).status, 0);
  assert.equal(readFileSync(outside, 'utf8'), 'keep\n');
  const file = put(dir, 'src/app.ts', 'keep\n');
  assert.equal(run(bash(`cat ${file}`), dir).status, 0);
  const binary = put(dir, 'image.png', 'keep\n');
  assert.equal(run(write(binary), dir).status, 0);
  assert.equal(readFileSync(file, 'utf8'), 'keep\n');
  assert.equal(readFileSync(binary, 'utf8'), 'keep\n');
});
