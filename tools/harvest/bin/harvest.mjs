#!/usr/bin/env node
// harvest scan [--accept]   snapshot source pieces into tools/harvest/.data/ and report the cross-reference
// harvest check [<file>]    report the cross-reference without writing anything. With a file of
//                           source ids (one per line), report only those
// harvest marketplace       rewrite the plugin list in .claude-plugin/marketplace.json
// harvest public [--staged | --tree | <range>]
//                           refuse private terms and prose copied from a private source, in what
//                           the change adds (default --staged). --accept-copies records the
//                           phrases the tracked Markdown shares with the sources today as reviewed
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkCrossref, runScan, writeMarketplace } from '../src/harvest.mjs';
import { acceptCopies, checkPublic, dataDir } from '../src/public.mjs';

const args = process.argv.slice(2);
const [command = 'scan', target] = args.filter((a) => !a.startsWith('-'));
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

if (command === 'marketplace') {
  const plugins = writeMarketplace(repoRoot);
  console.log(`${plugins.length} plugins listed in .claude-plugin/marketplace.json`);
  for (const p of plugins) console.log(`  ${p.name}`);
} else if (command === 'scan') {
  const { families, scanResult, report } = runScan(repoRoot, { accept: args.includes('--accept') });
  const unique = families.reduce((n, f) => n + f.pieces.length, 0);
  console.log(`${scanResult.pieces.length} pieces found, ${unique} unique, ${families.length} families`);
  console.log(`${report.mapped.length} mapped into a plugin, ${report.leftOut.length} left out, ${report.unmapped.length} unmapped, ${report.changed.length} changed since mapped`);
  console.log('See tools/harvest/.data/CROSSREF.md and tools/harvest/.data/CATALOG.md');
  if (report.unmapped.length || report.changed.length) process.exitCode = 1;
} else if (command === 'check') {
  const report = checkCrossref(repoRoot);
  const only = target ? new Set(fs.readFileSync(target, 'utf8').split('\n').map((l) => l.trim()).filter(Boolean)) : null;
  const pick = (list) => (only ? list.filter((s) => only.has(s.id)) : list);
  const unmapped = pick(report.unmapped);
  const total = only ? only.size : report.total;
  console.log(`${total} sources: ${pick(report.mapped).length} mapped, ${pick(report.leftOut).length} left out, ${unmapped.length} unmapped`);
  for (const s of unmapped) console.log(`  unmapped ${s.id}`);
  for (const id of report.notScanned) console.log(`  matches nothing ${id}`);
  if (unmapped.length) process.exitCode = 1;
} else if (command === 'public') {
  const repo = process.cwd();
  if (args.includes('--accept-copies')) {
    const data = dataDir(repo);
    if (!data) { console.error('public: no tools/harvest/.data here to record into'); process.exit(2); }
    console.log(`public: ${acceptCopies(repo, data)} shared phrases recorded as reviewed`);
  } else {
    const mode = args.includes('--tree') ? '--tree' : target ?? '--staged';
    let result;
    try { result = checkPublic(repo, mode); } catch (error) { result = { status: 2, lines: [`public: ${error.message}`] }; }
    for (const line of result.lines) console.log(`[public] ${line}`);
    process.exitCode = result.status;
  }
} else {
  console.error('Usage: harvest <scan [--accept] | check [<file of ids>] | marketplace | public [--staged | --tree | <range>] [--accept-copies]>');
  process.exit(2);
}
