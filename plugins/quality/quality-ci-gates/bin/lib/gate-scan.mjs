// gate-scan --staged | --tree | <range> [--only secrets,content,headers,messages] [--repo <dir>] [--config <file>]
//
// The content scans on what a change adds: credentials, forbidden paths and the project's line
// rules, licence headers on new files, and (for a range) the commit-message rules. A range is read
// commit by commit. Exit 0 clean, 1 a finding, 2 a scan could not run: a scan that cannot read its
// input or its rules stops, it never passes.
import { loadConfig, main, parseArgs, repoRoot } from './common.mjs';
import { scanContent, scanHeaders, scanMessages, scanSecrets } from './scans.mjs';

export const SCANS = ['secrets', 'content', 'headers', 'messages'];
const RUN = { secrets: scanSecrets, content: scanContent, headers: scanHeaders, messages: scanMessages };

/** Runs the chosen scans and returns the worst status. Messages are judged for a range only. */
export function runScans(repo, mode, config, only = SCANS, out = (l) => process.stdout.write(`${l}\n`)) {
  let status = 0;
  for (const name of only) {
    if (name === 'messages' && mode.startsWith('--')) continue;
    let result;
    try { result = RUN[name](repo, mode, config); } catch (error) { result = { status: 2, lines: [`${name}: ${error.message}`] }; }
    for (const line of result.lines) out(`[gate-scan] ${line}`);
    status = Math.max(status, result.status);
  }
  return status;
}

export const cli = (argv) => main('gate-scan', () => {
  const { flags, words } = parseArgs(argv, ['only', 'repo', 'config']);
  const mode = flags.staged ? '--staged' : flags.tree ? '--tree' : words[0];
  if (!mode) throw new Error('usage: gate-scan --staged | --tree | <range> [--only secrets,content,headers,messages] [--repo <dir>] [--config <file>]');
  const repo = repoRoot(flags.repo ?? process.cwd());
  if (!repo) throw new Error('not in a git checkout');
  const only = flags.only ? flags.only.split(',') : SCANS;
  const bad = only.filter((n) => !SCANS.includes(n));
  if (bad.length) throw new Error(`no scan named ${bad.join(', ')} (${SCANS.join(', ')})`);
  return runScans(repo, mode, loadConfig(repo, flags.config), only);
});
