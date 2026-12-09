// Merge a permission policy and plugin switches into a project's .claude/settings.json, and the
// personal-file lines into .gitignore. Adds only. Never removes, reorders or rewrites an existing entry.
// Prints the change list. Writes only with --write.
import fs from 'node:fs';
import path from 'node:path';
import { detectStacks } from './detect.mjs';
import { exists, list, loadData, parseArgs, readJson, readText, refuseSymlink, writeJson, writeText } from './common.mjs';

const LISTS = ['allow', 'ask', 'deny'];

// `Bash(git push:*)` is the older spelling of `Bash(git push *)`. Compare rules in one spelling.
export const normalizeRule = (rule) => rule.trim().replace(/:\*\)$/, ' *)').replace(/\s+/g, ' ');

export function buildPolicy(stacks, { denyRm = false } = {}) {
  const policy = loadData('policy.json');
  const out = { allow: [...policy.base.allow], ask: [...policy.base.ask], deny: [...policy.base.deny] };
  for (const s of stacks) {
    out.allow.push(...(s.permissions.allow ?? []));
    out.ask.push(...(s.permissions.ask ?? []));
    out.deny.push(...(s.permissions.deny ?? []));
  }
  if (denyRm) out.deny.push(...policy.denyRm);
  for (const key of LISTS) out[key] = [...new Set(out[key])];
  return out;
}

export function mergeSettings(current, { policy = null, plugins = [], marketplace, marketplaceRepo = null }) {
  const next = structuredClone(current ?? {});
  const changes = [];
  const conflicts = [];
  let kept = 0;

  if (policy) {
    next.permissions ??= {};
    const where = new Map();
    for (const key of LISTS) for (const rule of next.permissions[key] ?? []) where.set(normalizeRule(rule), key);
    for (const key of LISTS) {
      for (const rule of policy[key]) {
        const at = where.get(normalizeRule(rule));
        if (at === key) { kept += 1; continue; }
        if (at) { conflicts.push(`${rule} is in permissions.${at}. The policy puts it in ${key}. Left as it is.`); continue; }
        (next.permissions[key] ??= []).push(rule);
        where.set(normalizeRule(rule), key);
        changes.push({ field: `permissions.${key}`, value: rule });
      }
    }
  }

  for (const name of plugins) {
    const id = name.includes('@') ? name : `${name}@${marketplace}`;
    const state = next.enabledPlugins?.[id];
    if (state === true) { kept += 1; continue; }
    if (state === false) { conflicts.push(`${id} is switched off in this file. Left off.`); continue; }
    (next.enabledPlugins ??= {})[id] = true;
    changes.push({ field: 'enabledPlugins', value: id });
  }

  if (marketplaceRepo) {
    const entry = { source: { source: 'github', repo: marketplaceRepo } };
    const have = next.extraKnownMarketplaces?.[marketplace];
    if (!have) {
      (next.extraKnownMarketplaces ??= {})[marketplace] = entry;
      changes.push({ field: 'extraKnownMarketplaces', value: `${marketplace} from ${marketplaceRepo}` });
    } else if (JSON.stringify(have) !== JSON.stringify(entry)) {
      conflicts.push(`extraKnownMarketplaces.${marketplace} already points somewhere else. Left as it is.`);
    } else kept += 1;
  }
  return { next, changes, conflicts, kept };
}

export function mergeGitignore(text, lines) {
  const have = new Set((text ?? '').split('\n').map((l) => l.trim()));
  const added = lines.filter((l) => !have.has(l) && !have.has(`/${l}`));
  if (!added.length) return { next: text, added };
  const base = text && !text.endsWith('\n') ? `${text}\n` : (text ?? '');
  return { next: `${base}${base ? '\n' : ''}# Claude Code personal files\n${added.join('\n')}\n`, added };
}

export function plan(root, opts) {
  const file = path.join(root, '.claude', 'settings.json');
  const current = readJson(file);
  const stacks = opts.stacks ?? detectStacks(root);
  const policy = opts.policy === false ? null : buildPolicy(stacks, { denyRm: opts.denyRm });
  const settings = mergeSettings(current, { policy, plugins: opts.plugins ?? [], marketplace: opts.marketplace, marketplaceRepo: opts.marketplaceRepo });
  const ignoreFile = path.join(root, '.gitignore');
  const useIgnore = exists(path.join(root, '.git')) || exists(ignoreFile);
  const ignore = useIgnore ? mergeGitignore(readText(ignoreFile), loadData('policy.json').gitignore) : { added: [] };
  return { file, created: current === undefined, settings, ignoreFile, ignore };
}

export function apply(p) {
  const writeSettings = p.settings.changes.length > 0;
  const writeIgnore = p.ignore.added.length > 0;
  // Check both targets first so a refusal leaves nothing half written.
  if (writeSettings) refuseSymlink(p.file);
  if (writeIgnore) refuseSymlink(p.ignoreFile);
  if (writeSettings) writeJson(p.file, p.settings.next);
  if (writeIgnore) writeText(p.ignoreFile, p.ignore.next);
}

export function report(p, written) {
  const lines = [];
  const s = p.settings;
  lines.push(`.claude/settings.json: ${p.created ? 'new file' : 'merge into the existing file'}`);
  const width = Math.max(0, ...s.changes.map((c) => c.field.length));
  for (const c of s.changes) lines.push(`  + ${c.field.padEnd(width)}  ${c.value}`);
  for (const c of s.conflicts) lines.push(`  ! ${c}`);
  if (s.kept) lines.push(`  = ${s.kept} already present`);
  if (!s.changes.length && !s.conflicts.length) lines.push('  no change');
  if (p.ignore.added.length) {
    lines.push('.gitignore:');
    for (const l of p.ignore.added) lines.push(`  + ${l}`);
  }
  const any = s.changes.length || p.ignore.added.length;
  lines.push(!any ? 'Nothing to change.' : written ? 'Written.' : 'Nothing written. Run again with --write to apply.');
  return lines.join('\n');
}

export async function main(argv) {
  const args = parseArgs(argv, ['write', 'deny-rm', 'no-policy', 'json', 'help']);
  if (args.help) {
    console.log('usage: ai-setup-settings [dir] [--stacks node,python] [--plugins a,b] [--marketplace name] [--marketplace-repo owner/repo] [--deny-rm] [--no-policy] [--json] [--write]');
    return 0;
  }
  const root = path.resolve(args._[0] ?? process.cwd());
  const specs = loadData('stacks.json');
  let stacks;
  if (args.stacks !== undefined) {
    const wanted = list(args.stacks);
    const unknown = wanted.filter((id) => !specs[id]);
    if (unknown.length) throw new Error(`unknown stack: ${unknown.join(', ')}. Known: ${Object.keys(specs).join(', ')}`);
    stacks = detectStacks(root).filter((s) => wanted.includes(s.id));
    for (const id of wanted) if (!stacks.some((s) => s.id === id)) stacks.push({ id, permissions: specs[id].permissions });
  }
  const p = plan(root, {
    stacks,
    policy: !args['no-policy'],
    denyRm: Boolean(args['deny-rm']),
    plugins: list(args.plugins),
    marketplace: args.marketplace ?? loadData('catalog.json').marketplace,
    marketplaceRepo: args['marketplace-repo'] ?? null,
  });
  if (args.write) apply(p);
  if (args.json) {
    console.log(JSON.stringify({ file: p.file, created: p.created, changes: p.settings.changes, conflicts: p.settings.conflicts, kept: p.settings.kept, gitignore: p.ignore.added, written: Boolean(args.write) }, null, 2));
  } else console.log(report(p, Boolean(args.write)));
  return 0;
}
