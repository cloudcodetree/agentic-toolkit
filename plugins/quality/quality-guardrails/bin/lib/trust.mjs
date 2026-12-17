// guardrails-trust: show the commands .claude/quality-guardrails.json asks the quality-gate and
// format-on-edit hooks to run in this project, and, with --yes, trust them. A hook runs a repo-chosen
// command only while the user's trust record holds its hash, so a changed command, test script or
// project formatter needs trusting again. --yes asks for a typed yes at the terminal (/dev/tty), so a
// tool call, which has none, cannot trust anything.
// Usage: guardrails-trust [--yes]
//
// The hooks' own code builds what is shown and hashed (hooks/lib/trust.py), so the two never differ.
// This script shows it and writes the record, never through a symlink.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PLAN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'hooks', 'lib', 'trust.py');
const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'guardrails-trust');
const LABELS = { trusted: 'trusted', changed: 'changed since trusted', untrusted: 'not trusted' };

const quote = (text) => `'${text.replace(/'/g, "'\\''")}'`;

/**
 * Ask at the controlling terminal and return the trimmed answer, or null when there is none.
 * stdin is not used: a tool call can pipe a yes into it, but it has no terminal.
 */
function ask(question) {
  let fd;
  try { fd = fs.openSync('/dev/tty', 'r+'); } catch { return null; }
  try {
    fs.writeSync(fd, question);
    const buf = Buffer.alloc(256);
    let line = '';
    while (!line.includes('\n') && line.length < 4096) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (n <= 0) break;
      line += buf.toString('utf8', 0, n);
    }
    return line.split('\n')[0].trim();
  } catch {
    return null;
  } finally {
    fs.closeSync(fd);
  }
}

/** The plan from the hooks' own code, or throws with a one-line reason. */
export function readPlan(folder) {
  const run = spawnSync('python3', ['-I', '-B', PLAN, folder], { encoding: 'utf8', timeout: 60000 });
  if (run.error) throw new Error(`python3 could not run (${run.error.code || run.error.message})`);
  if (run.status !== 0) throw new Error(`the plan failed: ${String(run.stderr).trim().split('\n').pop()}`);
  return JSON.parse(run.stdout);
}

function readRecord(file) {
  let st;
  try { st = fs.lstatSync(file); } catch (error) { if (error.code === 'ENOENT') return {}; throw error; }
  if (!st.isFile()) throw new Error(`${file} is a symlink or not a file; refusing to use it`);
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(`${file} is not a JSON object`);
  return data;
}

function writeRecord(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  let st = null;
  try { st = fs.lstatSync(file); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (st && !st.isFile()) throw new Error(`${file} is a symlink or not a file; refusing to write it`);
  const body = `${JSON.stringify(data, null, 2)}\n`;
  if (!st) { fs.writeFileSync(file, body, { flag: 'wx', mode: 0o600 }); return; }
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, body, { flag: 'wx', mode: 0o600 });
  try { fs.renameSync(tmp, file); } catch (error) { fs.rmSync(tmp, { force: true }); throw error; }
}

export function main(argv, folder = process.cwd()) {
  const unknown = argv.filter((a) => a !== '--yes');
  if (unknown.length) { console.error('usage: guardrails-trust [--yes]'); return 2; }
  const yes = argv.includes('--yes');
  let plan;
  try { plan = readPlan(folder); } catch (error) { console.error(`guardrails-trust: ${error.message}`); return 2; }

  console.log(`project: ${plan.project}`);
  if (!plan.settings) { console.log('no .claude/quality-guardrails.json here: no hook runs a project command, nothing to trust'); return 0; }
  for (const problem of plan.problems) console.log(`settings problem: ${problem}`);
  if (!plan.items.length) { console.log('quality_gate and format_on_edit run no project command here: nothing to trust'); return 0; }

  let open = 0;
  const entry = {};
  for (const item of plan.items) {
    if (item.state === 'refused') {
      console.log(`${item.key}: refused: ${item.reason}`);
    } else {
      console.log(`${item.key}: ${LABELS[item.state]}`);
      entry[item.key] = item.hash;
      if (item.state !== 'trusted') open++;
    }
    for (const line of item.lines) console.log(`  ${line}`);
  }
  console.log('Trust binds these commands, the test script and the project formatters, not the code they load.');
  if (!Object.keys(entry).length) return 2;
  if (!yes) {
    if (open) {
      console.log('Read each command and what it runs. To let the hooks run them in this project, run this in your own terminal:');
      console.log(`  cd ${quote(plan.project)} && ${quote(BIN)} --yes`);
    }
    return 0;
  }
  const answer = ask(`Trust these commands for ${plan.project}? Type yes to trust them: `);
  if (answer === null) {
    console.error('guardrails-trust: --yes needs you to confirm at a terminal, and none is attached, as in a tool call. '
      + 'Nothing was trusted. To trust these commands, run this yourself in a terminal:');
    console.error(`  cd ${quote(plan.project)} && ${quote(BIN)} --yes`);
    return 2;
  }
  if (answer !== 'yes') { console.log('Nothing was trusted.'); return 1; }
  try {
    const record = readRecord(plan.record);
    writeRecord(plan.record, { ...record, [plan.project]: entry });
  } catch (error) {
    console.error(`guardrails-trust: cannot write the trust record: ${error.message}`);
    return 2;
  }
  console.log(`trusted ${Object.keys(entry).length} setting(s) in ${plan.record}`);
  return 0;
}
